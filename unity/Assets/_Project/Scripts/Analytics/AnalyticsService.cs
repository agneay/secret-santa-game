using System;
using System.Collections.Generic;
using Newtonsoft.Json;
using SecretSanta.Auth;
using SecretSanta.Net;
using UnityEngine;

namespace SecretSanta.Analytics
{
    /// <summary>
    /// Batches game events every 10 seconds and sends them to Firehose (via an optional HTTPS ingest endpoint
    /// in AwsConfig), following docs/integration-contracts.md section 4.
    /// </summary>
    public static class AnalyticsService
    {
        const float FlushIntervalSeconds = 10f;

        [Serializable]
        sealed class GameEvent
        {
            public string eventType;
            public string playerId;
            public string groupId;
            public string ts;
            public Dictionary<string, object> props;
        }

        static readonly List<GameEvent> Queue = new List<GameEvent>();
        static bool _initialized;
        static bool _flushing;
        static float _nextFlush;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            Queue.Clear();
            _initialized = false;
            _flushing = false;
            _nextFlush = 0f;
        }

        public static void EnsureStarted()
        {
            if (_initialized) return;
            _initialized = true;
            _nextFlush = MainThread.Now + FlushIntervalSeconds;
            Track("app_open");
            MainThread.Tick += OnTick;
        }

        public static void Track(string eventType, string groupId = null, Dictionary<string, object> props = null)
        {
            EnsureStartedIfNeeded();
            Queue.Add(new GameEvent
            {
                eventType = eventType,
                playerId = AuthSession.IsSignedIn ? AuthSession.UserId : "anonymous",
                groupId = groupId ?? "",
                ts = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                props = props ?? new Dictionary<string, object>()
            });
        }

        static void EnsureStartedIfNeeded()
        {
            if (_initialized) return;
            _initialized = true;
            _nextFlush = MainThread.Now + FlushIntervalSeconds;
            MainThread.Tick += OnTick;
        }

        static void OnTick()
        {
            if (MainThread.Now < _nextFlush) return;
            _nextFlush = MainThread.Now + FlushIntervalSeconds;
            FlushLoop();
        }

        static async void FlushLoop()
        {
            if (_flushing || Queue.Count == 0) return;
            var config = Services.Config;
            var batch = Queue.ToArray();
            Queue.Clear();

            if (config == null || string.IsNullOrWhiteSpace(config.firehoseEndpoint))
            {
                Debug.Log($"[Analytics] Buffered {batch.Length} event(s) (no firehoseEndpoint configured).");
                return;
            }

            _flushing = true;
            try
            {
                var json = JsonConvert.SerializeObject(new { streamName = config.firehoseStreamName, records = batch });
                var headers = new Dictionary<string, string> { ["Content-Type"] = "application/json" };
                if (AuthSession.IsSignedIn && !string.IsNullOrEmpty(AuthSession.IdToken))
                    headers["Authorization"] = AuthSession.IdToken;
                var resp = await WebRequestAsync.PostJsonAsync(config.firehoseEndpoint.Trim(), json, headers);
                if (resp.Status < 200 || resp.Status >= 300)
                    Debug.LogWarning($"[Analytics] Flush returned HTTP {resp.Status}: {resp.Error}");
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Analytics] Flush failed: " + e.Message);
            }
            finally
            {
                _flushing = false;
            }
        }
    }
}
