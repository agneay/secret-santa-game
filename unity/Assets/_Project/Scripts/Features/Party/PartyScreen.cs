using System;
using System.Collections.Generic;
using System.Text;
using SecretSanta.Analytics;
using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Features.Lobby;
using UnityEngine;
using SecretSanta.Ui;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace SecretSanta.Features.Party
{
    /// <summary>
    /// Live unwrap party & leaderboard screen. Connects via myPartyTicket and
    /// PartyRealtimeClient, batches taps every 250 ms, and displays live scores + final badges.
    /// </summary>
    public sealed class PartyScreen : MonoBehaviour
    {
        public const string SceneName = "Party";
        const float TapBatchInterval = 0.25f;

        [Header("UI")]
        public Text headerText;
        public Text timerText;
        public Text playersText;
        public Text leaderboardText;
        public Text statusText;
        public Button startRoundButton;
        public Button tapGiftButton;
        public Button backToLobbyButton;

        ISecretSantaApi _api;
        Group _group;
        PartyRealtimeClient _client;
        int _pendingTaps;
        float _tapTimer;
        bool _recordedFinish;

        bool _partyClosed;

        async void Awake()
        {
            _api = Services.Api;
            _group = GameContext.SelectedGroup;
            if (!AuthSession.IsSignedIn || _group == null)
            {
                SceneManager.LoadScene(LobbyScreen.SceneName);
                return;
            }

            headerText.text = $"{_group.name} · Live Party";
            timerText.text = "Connecting…";
            playersText.text = "";
            leaderboardText.text = "";
            statusText.text = "Fetching party ticket…";

            startRoundButton.onClick.AddListener(OnStartRound);
            tapGiftButton.onClick.AddListener(OnTapGift);
            backToLobbyButton.onClick.AddListener(() => SnowSwirl.LoadScene(LobbyScreen.SceneName));
            startRoundButton.interactable = false;
            tapGiftButton.interactable = false;

            _client = new PartyRealtimeClient();
            _client.StateChanged += RefreshUi;
            _client.ErrorReceived += msg => statusText.text = msg;

            try
            {
                var ticket = await _api.MyPartyTicketAsync(_group.id);
                if (ticket == null)
                {
                    _partyClosed = true;
                    statusText.text = "Party hasn't opened yet. Wait for reveal night!";
                    timerText.text = "The party opens on reveal night";
                    return;
                }
                AnalyticsService.Track("party_joined", _group.id);
                statusText.text = ticket.endpoint.StartsWith("mock://")
                    ? "Connected to mock party (3 simulated players)."
                    : "Connected to live party!";
                _client.Connect(ticket);
                await LoadGroupLeaderboardAsync();
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Party] join failed: " + e);
                _partyClosed = true;
                timerText.text = "Couldn't join the party";
                statusText.text = "Couldn't reach the party. Go back to the lobby and try again.";
            }
        }

        void OnDestroy() => _client?.Dispose();

        void Update()
        {
            if (_client == null || _partyClosed) return;
            _client.TickCountdownTransition();
            UpdateTimerLabel();

            if (_client.State == PartyState.Running)
            {
                _tapTimer += Time.unscaledDeltaTime;
                if (_tapTimer >= TapBatchInterval)
                {
                    _tapTimer = 0f;
                    if (_pendingTaps > 0)
                    {
                        var batch = _pendingTaps;
                        _pendingTaps = 0;
                        _client.SendTapBatch(batch);
                    }
                }
            }
        }

        void OnStartRound()
        {
            _recordedFinish = false;
            _pendingTaps = 0;
            _client.StartRound();
        }

        void OnTapGift()
        {
            if (_client.State != PartyState.Running) return;
            _pendingTaps++;
        }

        void UpdateTimerLabel()
        {
            var now = DateTime.UtcNow.AddMilliseconds(_client.ClockOffsetMs);
            switch (_client.State)
            {
                case PartyState.Connecting:
                    timerText.text = "Connecting to party…";
                    break;
                case PartyState.Lobby:
                    timerText.text = "Waiting for everyone to arrive. Press Start when at least 2 of you are here!";
                    break;
                case PartyState.Countdown:
                    var left = Math.Max(0, (_client.StartsAtUtc - now).TotalSeconds);
                    timerText.text = $"Get ready to unwrap! Round {_client.Round} starts in {left:0}…";
                    break;
                case PartyState.Running:
                    var rem = Math.Max(0, (_client.EndsAtUtc - now).TotalSeconds);
                    timerText.text = $"Tap the present as fast as you can! {rem:0}s left";
                    break;
                case PartyState.Completed:
                    timerText.text = string.IsNullOrEmpty(_client.Winner)
                        ? $"Round {_client.Round} is over! Nobody unwrapped anything. Play again?"
                        : $"{DisplayNameFor(_client.Winner)} is the Fastest Unwrapper! Bragging rights until gift day.";
                    break;
            }
        }

        void RefreshUi()
        {
            var connectedCount = 0;
            var pb = new StringBuilder();
            foreach (var p in _client.Players)
            {
                if (p.connected) connectedCount++;
                pb.Append(p.connected ? "● " : "○ ");
                pb.AppendLine(DisplayNameFor(p.userId));
            }
            playersText.text = pb.Length > 0 ? pb.ToString().TrimEnd() : "No players yet.";

            startRoundButton.interactable =
                (_client.State == PartyState.Lobby || _client.State == PartyState.Completed) && connectedCount >= 2;
            tapGiftButton.interactable = _client.State == PartyState.Running;

            var lb = new StringBuilder();
            if (_client.State == PartyState.Completed && _client.Results.Count > 0)
            {
                for (var i = 0; i < _client.Results.Count; i++)
                {
                    var e = _client.Results[i];
                    var badges = BadgeText(e.badges);
                    lb.AppendLine($"{i + 1}. {DisplayNameFor(e.userId)} — {e.score} presents{badges}");
                }
                if (!_recordedFinish)
                {
                    _recordedFinish = true;
                    var me = AuthSession.UserId ?? "me";
                    var myScore = _client.Scores.TryGetValue(me, out var s) ? s : 0;
                    AnalyticsService.Track("minigame_finished", _group.id, new Dictionary<string, object>
                    {
                        { "round", _client.Round },
                        { "score", myScore }
                    });
                }
            }
            else if (_client.Scores.Count > 0)
            {
                var ordered = new List<KeyValuePair<string, int>>(_client.Scores);
                ordered.Sort((a, b) => b.Value.CompareTo(a.Value));
                for (var i = 0; i < ordered.Count; i++)
                    lb.AppendLine($"{i + 1}. {DisplayNameFor(ordered[i].Key)} — {ordered[i].Value} pts");
            }
            else
            {
                lb.Append("Scores will appear once the round begins.");
            }
            leaderboardText.text = lb.ToString().TrimEnd();
            UpdateTimerLabel();
        }

        async System.Threading.Tasks.Task LoadGroupLeaderboardAsync()
        {
            if (_api == null || _group == null) return;
            try
            {
                var entries = await _api.LeaderboardAsync(_group.id);
                if (entries == null || entries.Count == 0 || _client.State == PartyState.Running) return;
                var sb = new StringBuilder("Group leaderboard (every round so far)\n");
                for (var i = 0; i < entries.Count; i++)
                {
                    var e = entries[i];
                    var badges = BadgeText(e.badges);
                    sb.AppendLine($"{i + 1}. {e.displayName} — {e.score} presents{badges}");
                }
                leaderboardText.text = sb.ToString().TrimEnd();
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Party] Leaderboard fetch failed: " + e.Message);
            }
        }

        /// <summary>Turns badge ids from the party server into words players understand.</summary>
        static string BadgeText(System.Collections.Generic.IList<string> badges)
        {
            if (badges == null || badges.Count == 0) return "";
            var names = new System.Collections.Generic.List<string>();
            foreach (var b in badges)
                names.Add(b switch
                {
                    "fast-unwrapper" => "Fastest Unwrapper",
                    "participant" => "Joined the fun",
                    _ => b
                });
            return "  · " + string.Join(", ", names);
        }

        string DisplayNameFor(string userId)
        {
            if (userId == AuthSession.UserId) return (string.IsNullOrEmpty(AuthSession.DisplayName) ? "You" : AuthSession.DisplayName) + " (you)";
            var m = _group?.FindMember(userId);
            return m != null && !string.IsNullOrEmpty(m.displayName) ? m.displayName : userId;
        }
    }
}
