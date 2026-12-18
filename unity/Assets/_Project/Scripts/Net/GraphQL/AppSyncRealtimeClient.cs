using System;
using System.Collections.Generic;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SecretSanta.Net.WebSockets;
using UnityEngine;

namespace SecretSanta.Net.GraphQL
{
    /// <summary>
    /// GraphQL subscriptions over the AppSync real-time WebSocket protocol
    /// (https://docs.aws.amazon.com/appsync/latest/devguide/real-time-websocket-client.html).
    ///
    /// One WebSocket carries every subscription. It opens with the first Subscribe and closes when the
    /// last one is disposed. If the connection drops or the server stops sending keep-alives, it
    /// reconnects with backoff and starts every subscription again with a fresh token.
    /// </summary>
    public sealed class AppSyncRealtimeClient
    {
        const string Subprotocol = "graphql-ws";
        const float DefaultTimeoutSeconds = 300f;
        const float MaxBackoffSeconds = 30f;

        enum State { Idle, Connecting, Ready }

        sealed class Subscription : IDisposable
        {
            public string Id;
            public string Document;
            public JObject Variables;
            public Action<JObject> OnData;
            public Action<string> OnError;
            public AppSyncRealtimeClient Owner;

            public void Dispose() => Owner?.Unsubscribe(this);
        }

        readonly GraphQLClient _http;
        readonly string _realtimeUrl;
        readonly string _apiHost;
        readonly Dictionary<string, Subscription> _subs = new Dictionary<string, Subscription>();

        IWebSocket _ws;
        State _state = State.Idle;
        float _timeoutSeconds = DefaultTimeoutSeconds;
        float _lastKeepAlive;
        float _reconnectAt = -1f;
        int _attempt;
        bool _tickHooked;

        /// <summary>True while the socket is connected and acknowledged.</summary>
        public bool IsLive => _state == State.Ready;

        /// <summary>Raised when IsLive changes.</summary>
        public event Action<bool> LiveChanged;

        /// <param name="http">Used for the ID token, and for the API host name AppSync wants in the auth header.</param>
        /// <param name="realtimeUrlOverride">Leave empty to derive it from the GraphQL URL.</param>
        public AppSyncRealtimeClient(GraphQLClient http, string realtimeUrlOverride = null)
        {
            _http = http;
            var uri = new Uri(http.Url);
            _apiHost = uri.Host;
            _realtimeUrl = DeriveRealtimeUrl(uri, realtimeUrlOverride);
        }

        /// <summary>
        /// https://abc.appsync-api.eu-west-1.amazonaws.com/graphql → wss://abc.appsync-realtime-api.eu-west-1.amazonaws.com/graphql.
        /// A custom domain such as https://api.example.com/graphql → wss://api.example.com/graphql/realtime.
        /// </summary>
        public static string DeriveRealtimeUrl(Uri graphqlUri, string overrideUrl = null)
        {
            if (!string.IsNullOrWhiteSpace(overrideUrl)) return overrideUrl.Trim();
            var host = graphqlUri.Host;
            return host.Contains(".appsync-api.")
                ? "wss://" + host.Replace(".appsync-api.", ".appsync-realtime-api.") + graphqlUri.AbsolutePath
                : "wss://" + host + graphqlUri.AbsolutePath.TrimEnd('/') + "/realtime";
        }

        /// <summary>
        /// Starts a subscription. onData gets the "data" object of each event, e.g. { "onGroupUpdated": {...} }.
        /// Dispose the result to stop it. Main thread only.
        /// </summary>
        public IDisposable Subscribe(string document, object variables, Action<JObject> onData, Action<string> onError)
        {
            var sub = new Subscription
            {
                Id = Guid.NewGuid().ToString(),
                Document = document,
                Variables = variables != null ? JObject.FromObject(variables) : new JObject(),
                OnData = onData,
                OnError = onError,
                Owner = this
            };
            _subs[sub.Id] = sub;

            if (!_tickHooked)
            {
                MainThread.Tick += OnTick;
                _tickHooked = true;
            }

            if (_state == State.Ready) SendStart(sub);
            else if (_state == State.Idle && _reconnectAt < 0) Connect();
            return sub;
        }

        void Unsubscribe(Subscription sub)
        {
            if (sub.Owner == null) return;
            sub.Owner = null;
            if (!_subs.Remove(sub.Id)) return;

            if (_state == State.Ready)
                Send(new JObject { ["type"] = "stop", ["id"] = sub.Id });

            if (_subs.Count == 0) Shutdown();
        }

        /// <summary>Closes the socket and drops every subscription.</summary>
        public void Shutdown()
        {
            _subs.Clear();
            _reconnectAt = -1f;
            _attempt = 0;
            if (_tickHooked)
            {
                MainThread.Tick -= OnTick;
                _tickHooked = false;
            }
            CloseSocket();
        }

        // ---------- connection ----------

        async void Connect()
        {
            _state = State.Connecting;
            _reconnectAt = -1f;

            string token;
            try
            {
                token = await _http.GetIdTokenAsync();
            }
            catch (ApiException e)
            {
                _state = State.Idle;
                foreach (var s in new List<Subscription>(_subs.Values)) s.OnError?.Invoke(e.Message);
                if (!e.IsAuthError) ScheduleReconnect();
                return;
            }

            if (_subs.Count == 0) { _state = State.Idle; return; }   // everything was disposed meanwhile

            var header = new JObject { ["host"] = _apiHost, ["Authorization"] = token }.ToString(Formatting.None);
            var url = _realtimeUrl
                      + "?header=" + Uri.EscapeDataString(Convert.ToBase64String(Encoding.UTF8.GetBytes(header)))
                      + "&payload=e30%3D";   // base64("{}")

            var ws = WebSocketFactory.Create();
            _ws = ws;
            ws.Opened += () => { if (_ws == ws) Send(new JObject { ["type"] = "connection_init" }); };
            ws.MessageReceived += text => { if (_ws == ws) OnMessage(text); };
            ws.Errored += error => { if (_ws == ws) Debug.LogWarning("[Realtime] " + error); };
            ws.Closed += code => { if (_ws == ws) OnClosed(code); };
            ws.Connect(url, Subprotocol);
        }

        void OnMessage(string text)
        {
            JObject msg;
            try { msg = JObject.Parse(text); }
            catch (JsonException) { Debug.LogWarning("[Realtime] Ignoring a message that isn't JSON."); return; }

            var type = (string)msg["type"];
            var id = (string)msg["id"];
            switch (type)
            {
                case "connection_ack":
                    var ms = (float?)msg["payload"]?["connectionTimeoutMs"];
                    _timeoutSeconds = ms.HasValue && ms.Value > 0 ? ms.Value / 1000f : DefaultTimeoutSeconds;
                    _lastKeepAlive = MainThread.Now;
                    _state = State.Ready;
                    _attempt = 0;
                    LiveChanged?.Invoke(true);
                    foreach (var s in new List<Subscription>(_subs.Values)) SendStart(s);
                    break;

                case "ka":
                    _lastKeepAlive = MainThread.Now;
                    break;

                case "start_ack":
                case "complete":
                    break;

                case "data":
                    if (id != null && _subs.TryGetValue(id, out var sub) && msg["payload"]?["data"] is JObject data)
                        sub.OnData?.Invoke(data);
                    break;

                case "error":
                case "connection_error":
                    var message = ErrorText(msg);
                    Debug.LogWarning($"[Realtime] {type}: {message}");
                    if (id != null && _subs.TryGetValue(id, out var failed))
                        failed.OnError?.Invoke(message);
                    else if (type == "connection_error")
                        CloseSocket(); // OnClosed is skipped for a socket we closed ourselves, so reconnect here
                    if (type == "connection_error" && _subs.Count > 0) ScheduleReconnect();
                    break;
            }
        }

        void OnClosed(int code)
        {
            var wasLive = _state == State.Ready;
            _ws = null;
            _state = State.Idle;
            if (wasLive) LiveChanged?.Invoke(false);
            if (_subs.Count > 0) ScheduleReconnect();
        }

        void OnTick()
        {
            if (_state == State.Ready && MainThread.Now - _lastKeepAlive > _timeoutSeconds)
            {
                Debug.LogWarning("[Realtime] No keep-alive from AppSync. Reconnecting.");
                CloseSocket();
                ScheduleReconnect();
            }

            if (_reconnectAt >= 0f && MainThread.Now >= _reconnectAt && _state == State.Idle)
                Connect();
        }

        void ScheduleReconnect()
        {
            if (_reconnectAt >= 0f) return;
            var delay = Mathf.Min(MaxBackoffSeconds, Mathf.Pow(2f, _attempt));
            _attempt++;
            _reconnectAt = MainThread.Now + delay;
            Debug.Log($"[Realtime] Reconnecting in {delay:0} s.");
        }

        void CloseSocket()
        {
            var ws = _ws;
            var wasLive = _state == State.Ready;
            _ws = null;
            _state = State.Idle;
            ws?.Close();
            if (wasLive) LiveChanged?.Invoke(false);
        }

        // ---------- messages ----------

        async void SendStart(Subscription sub)
        {
            string token;
            try { token = await _http.GetIdTokenAsync(); }
            catch (ApiException e) { sub.OnError?.Invoke(e.Message); return; }

            if (_state != State.Ready || !_subs.ContainsKey(sub.Id)) return;

            var request = new JObject { ["query"] = sub.Document, ["variables"] = sub.Variables };
            Send(new JObject
            {
                ["id"] = sub.Id,
                ["type"] = "start",
                ["payload"] = new JObject
                {
                    ["data"] = request.ToString(Formatting.None),   // AppSync wants this as a JSON string
                    ["extensions"] = new JObject
                    {
                        ["authorization"] = new JObject { ["host"] = _apiHost, ["Authorization"] = token }
                    }
                }
            });
        }

        void Send(JObject message) => _ws?.Send(message.ToString(Formatting.None));

        static string ErrorText(JObject msg)
        {
            var errors = msg["payload"]?["errors"] as JArray;
            if (errors == null || errors.Count == 0) return "Subscription error.";
            var first = errors[0];
            return (string)first["message"] ?? (string)first["errorType"] ?? first.ToString(Formatting.None);
        }
    }
}
