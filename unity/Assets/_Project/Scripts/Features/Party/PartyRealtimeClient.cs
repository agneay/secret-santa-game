using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Net;
using SecretSanta.Net.WebSockets;
using UnityEngine;

namespace SecretSanta.Features.Party
{
    public enum PartyState { Connecting, Lobby, Countdown, Running, Completed }

    public sealed class PartyPlayer
    {
        public string userId;
        public bool connected;
    }

    public sealed class PartyResultEntry
    {
        public string userId;
        public int score;
        public List<string> badges = new List<string>();
    }

    /// <summary>
    /// Live reveal party client following party/docs/unity-integration.md.
    /// Talks over WebSocket (BrowserWebSocket on WebGL, DotNetWebSocket elsewhere) or runs a
    /// 3-bot local simulation when ticket.endpoint == "mock://party".
    /// </summary>
    public sealed class PartyRealtimeClient : IDisposable
    {
        public PartyState State { get; private set; } = PartyState.Connecting;
        public int Round { get; private set; } = 1;
        public string Winner { get; private set; }
        public DateTime StartsAtUtc { get; private set; }
        public DateTime EndsAtUtc { get; private set; }
        public double ClockOffsetMs { get; private set; }

        public List<PartyPlayer> Players { get; } = new List<PartyPlayer>();
        public Dictionary<string, int> Scores { get; } = new Dictionary<string, int>();
        public List<PartyResultEntry> Results { get; } = new List<PartyResultEntry>();

        public event Action StateChanged;
        public event Action<string> ErrorReceived;

        PartyTicket _ticket;
        IWebSocket _ws;
        bool _disposed;
        bool _isMock;
        int _reconnectAttempt;
        int _seq;

        // Mock simulation state
        float _mockTimer;
        bool _mockActive;

        public void Connect(PartyTicket ticket)
        {
            _ticket = ticket;
            _isMock = ticket == null || string.IsNullOrEmpty(ticket.endpoint) || ticket.endpoint.StartsWith("mock://");
            if (_isMock)
            {
                StartMockLobby();
                return;
            }
            OpenSocket();
        }

        public void StartRound()
        {
            if (_isMock)
            {
                if (State != PartyState.Lobby && State != PartyState.Completed) return;
                Round++;
                Scores.Clear();
                foreach (var p in Players) Scores[p.userId] = 0;
                Winner = null;
                Results.Clear();
                StartsAtUtc = DateTime.UtcNow.AddSeconds(3);
                EndsAtUtc = StartsAtUtc.AddSeconds(20);
                ClockOffsetMs = 0;
                State = PartyState.Countdown;
                _mockTimer = 0f;
                _mockActive = true;
                StateChanged?.Invoke();
                RunMockRoundLoop();
                return;
            }
            SendJson(new { action = "start" });
        }

        public void SendTapBatch(int count)
        {
            if (count <= 0 || State != PartyState.Running) return;
            _seq++;
            if (_isMock)
            {
                var me = AuthSession.UserId ?? "me";
                Scores[me] = (Scores.TryGetValue(me, out var s) ? s : 0) + Mathf.Min(count, 6);
                StateChanged?.Invoke();
                return;
            }
            SendJson(new { action = "tap", n = count, seq = _seq });
        }

        public void Dispose()
        {
            _disposed = true;
            _mockActive = false;
            CloseSocket();
        }

        // ---------- real WebSocket ----------

        void OpenSocket()
        {
            if (_disposed || _ticket == null) return;
            CloseSocket();
            State = PartyState.Connecting;
            StateChanged?.Invoke();

            var sep = _ticket.endpoint.Contains("?") ? "&" : "?";
            var url = $"{_ticket.endpoint}{sep}party={Uri.EscapeDataString(_ticket.gameSessionId)}&token={Uri.EscapeDataString(_ticket.playerSessionId)}";
            _ws = WebSocketFactory.Create();
            _ws.Opened += OnOpen;
            _ws.MessageReceived += OnMessage;
            _ws.Errored += err => ErrorReceived?.Invoke(err);
            _ws.Closed += _ => ScheduleReconnect();

            try
            {
                // Never log the full URL or token per contract
                _ws.Connect(url, null);
            }
            catch (Exception e)
            {
                ErrorReceived?.Invoke("Party connection failed: " + e.Message);
                ScheduleReconnect();
            }
        }

        void OnOpen()
        {
            _reconnectAttempt = 0;
            MainThread.Post(() => SendJson(new { action = "sync" }));
        }

        void OnMessage(string raw)
        {
            MainThread.Post(() => HandleFrame(raw));
        }

        void HandleFrame(string raw)
        {
            if (_disposed || string.IsNullOrEmpty(raw)) return;
            try
            {
                var obj = JObject.Parse(raw);
                var type = (string)obj["type"];
                switch (type)
                {
                    case "lobby":
                        Players.Clear();
                        if (obj["players"] is JArray arr)
                            foreach (var p in arr)
                                Players.Add(new PartyPlayer { userId = (string)p["userId"], connected = (bool?)p["connected"] ?? false });
                        if (State == PartyState.Connecting) State = PartyState.Lobby;
                        StateChanged?.Invoke();
                        break;

                    case "countdown":
                        Round = (int?)obj["round"] ?? 1;
                        _seq = 0;
                        Winner = null;
                        Results.Clear();
                        UpdateClockOffset((string)obj["serverTime"]);
                        StartsAtUtc = ParseUtc((string)obj["startsAt"]);
                        EndsAtUtc = ParseUtc((string)obj["endsAt"]);
                        State = DateTime.UtcNow.AddMilliseconds(ClockOffsetMs) >= StartsAtUtc ? PartyState.Running : PartyState.Countdown;
                        StateChanged?.Invoke();
                        break;

                    case "progress":
                        if (obj["scores"] is JObject sc)
                            foreach (var kv in sc)
                                Scores[kv.Key] = (int?)kv.Value ?? 0;
                        if (State == PartyState.Countdown && DateTime.UtcNow.AddMilliseconds(ClockOffsetMs) >= StartsAtUtc)
                            State = PartyState.Running;
                        StateChanged?.Invoke();
                        break;

                    case "results":
                        var resRound = (int?)obj["round"] ?? Round;
                        if (State == PartyState.Completed && resRound == Round) break;
                        Round = resRound;
                        Winner = (string)obj["winner"];
                        Results.Clear();
                        if (obj["entries"] is JArray entries)
                            foreach (var e in entries)
                                Results.Add(e.ToObject<PartyResultEntry>());
                        State = PartyState.Completed;
                        StateChanged?.Invoke();
                        break;

                    case "error":
                        var code = (string)obj["code"];
                        var msg = (string)obj["message"];
                        ErrorReceived?.Invoke($"{code}: {msg}");
                        break;
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Party] Invalid frame: " + e.Message);
            }
        }

        public void TickCountdownTransition()
        {
            if (State == PartyState.Countdown && DateTime.UtcNow.AddMilliseconds(ClockOffsetMs) >= StartsAtUtc)
            {
                State = PartyState.Running;
                StateChanged?.Invoke();
            }
        }

        async void ScheduleReconnect()
        {
            if (_disposed || _isMock) return;
            var delay = Mathf.Min(8f, Mathf.Pow(2f, _reconnectAttempt++));
            await MainThread.Delay(delay);
            if (!_disposed) OpenSocket();
        }

        void SendJson(object payload)
        {
            if (_ws == null) return;
            try
            {
                _ws.Send(JsonConvert.SerializeObject(payload));
            }
            catch (Exception e)
            {
                ErrorReceived?.Invoke("Send failed: " + e.Message);
            }
        }

        void CloseSocket()
        {
            if (_ws == null) return;
            try { _ws.Close(); } catch { }
            _ws = null;
        }

        void UpdateClockOffset(string serverTimeIso)
        {
            if (DateTime.TryParse(serverTimeIso, null, System.Globalization.DateTimeStyles.AdjustToUniversal, out var srv))
                ClockOffsetMs = (srv - DateTime.UtcNow).TotalMilliseconds;
        }

        static DateTime ParseUtc(string iso) =>
            DateTime.TryParse(iso, null, System.Globalization.DateTimeStyles.AdjustToUniversal, out var dt) ? dt : DateTime.UtcNow;

        // ---------- mock 3-bot party ----------

        void StartMockLobby()
        {
            var me = AuthSession.UserId ?? "me";
            Players.Clear();
            Players.Add(new PartyPlayer { userId = me, connected = true });
            Players.Add(new PartyPlayer { userId = "mock-holly", connected = true });
            Players.Add(new PartyPlayer { userId = "mock-jasper", connected = true });
            Players.Add(new PartyPlayer { userId = "mock-noel", connected = true });
            Round = 0;
            State = PartyState.Lobby;
            StateChanged?.Invoke();
        }

        async void RunMockRoundLoop()
        {
            while (_mockActive && !_disposed)
            {
                await MainThread.Delay(0.25f);
                if (!_mockActive || _disposed) return;

                _mockTimer += 0.25f;
                var now = DateTime.UtcNow;
                if (State == PartyState.Countdown && now >= StartsAtUtc)
                {
                    State = PartyState.Running;
                    StateChanged?.Invoke();
                }
                else if (State == PartyState.Running)
                {
                    foreach (var p in Players)
                    {
                        if (p.userId == (AuthSession.UserId ?? "me")) continue;
                        Scores[p.userId] = (Scores.TryGetValue(p.userId, out var s) ? s : 0) + UnityEngine.Random.Range(1, 5);
                    }
                    if (now >= EndsAtUtc)
                    {
                        FinalizeMockResults();
                        return;
                    }
                    StateChanged?.Invoke();
                }
            }
        }

        void FinalizeMockResults()
        {
            _mockActive = false;
            var sorted = Players.Select(p => new PartyResultEntry
            {
                userId = p.userId,
                score = Scores.TryGetValue(p.userId, out var s) ? s : 0
            }).OrderByDescending(e => e.score).ThenBy(e => e.userId, StringComparer.Ordinal).ToList();

            var top = sorted.Count > 0 ? sorted[0].score : 0;
            foreach (var e in sorted)
            {
                if (e.score > 0 && e.score == top) e.badges.Add("fast-unwrapper");
                if (e.score >= 1) e.badges.Add("participant");
            }
            Winner = top > 0 ? sorted[0].userId : null;
            Results.Clear();
            Results.AddRange(sorted);
            State = PartyState.Completed;
            StateChanged?.Invoke();
        }
    }
}
