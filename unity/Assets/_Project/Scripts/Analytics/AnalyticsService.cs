using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SecretSanta.Auth;
using SecretSanta.Config;
using SecretSanta.Net;
using UnityEngine;

namespace SecretSanta.Analytics
{
    /// <summary>
    /// Batches game events every 10 seconds and sends them directly to Firehose
    /// (Firehose_20150804.PutRecordBatch) using temporary credentials from the Cognito
    /// Identity Pool and AWS SigV4 signing, per docs/integration-contracts.md section 4.
    /// </summary>
    public static class AnalyticsService
    {
        const float FlushIntervalSeconds = 10f;
        const int MaxQueueSize = 500;
        const int MaxBatchSize = 500;

        [Serializable]
        sealed class GameEvent
        {
            public string eventType;
            public string playerId;
            public string groupId;
            public string ts;
            public Dictionary<string, object> props;
        }

        sealed class TempCreds
        {
            public string AccessKeyId;
            public string SecretKey;
            public string SessionToken;
            public DateTime ExpiresAtUtc;
            public string ForUserId;
        }

        static readonly List<GameEvent> Queue = new List<GameEvent>();
        static bool _initialized;
        static bool _flushing;
        static float _nextFlush;
        static string _identityId;
        static string _identityForUserId;
        static TempCreds _creds;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            Queue.Clear();
            _initialized = false;
            _flushing = false;
            _nextFlush = 0f;
            _identityId = null;
            _identityForUserId = null;
            _creds = null;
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
            if (Queue.Count >= MaxQueueSize)
                Queue.RemoveAt(0); // cap in-memory buffer during long offline sessions

            Queue.Add(new GameEvent
            {
                eventType = eventType,
                playerId = AuthSession.IsSignedIn ? AuthSession.UserId : "anonymous",
                groupId = groupId ?? "",
                ts = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture),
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
            if (config == null || config.UseMock ||
                string.IsNullOrWhiteSpace(config.cognitoIdentityPoolId) ||
                string.IsNullOrWhiteSpace(config.firehoseStreamName))
            {
                return;
            }
            if (!AuthSession.IsSignedIn || string.IsNullOrEmpty(AuthSession.IdToken))
                return;

            _flushing = true;
            var count = Math.Min(Queue.Count, MaxBatchSize);
            var batch = Queue.GetRange(0, count);
            Queue.RemoveRange(0, count);

            try
            {
                var creds = await GetCredentialsAsync(config);
                if (creds == null)
                {
                    Requeue(batch);
                    return;
                }

                var records = new JArray();
                foreach (var ev in batch)
                {
                    var line = JsonConvert.SerializeObject(ev);
                    var b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(line));
                    records.Add(new JObject { ["Data"] = b64 });
                }

                var body = new JObject
                {
                    ["DeliveryStreamName"] = config.firehoseStreamName.Trim(),
                    ["Records"] = records
                }.ToString(Formatting.None);

                var region = config.region.Trim();
                var host = $"firehose.{region}.amazonaws.com";
                var headers = SigV4.SignJsonPost(
                    host, region, "firehose", "Firehose_20150804.PutRecordBatch",
                    body, creds.AccessKeyId, creds.SecretKey, creds.SessionToken, DateTime.UtcNow);

                var resp = await WebRequestAsync.PostJsonAsync($"https://{host}/", body, headers);
                if (resp.Status < 200 || resp.Status >= 300)
                {
                    Debug.LogWarning($"[Analytics] Firehose PutRecordBatch HTTP {resp.Status}: {resp.Error}");
                    if (resp.Status == 400 || resp.Status == 403) _creds = null;
                    Requeue(batch);
                    return;
                }

                var parsed = JObject.Parse(resp.Body);
                var failedCount = (int?)parsed["FailedPutCount"] ?? 0;
                if (failedCount > 0 && parsed["RequestResponses"] is JArray responses)
                {
                    var failed = new List<GameEvent>();
                    for (var i = 0; i < batch.Count && i < responses.Count; i++)
                    {
                        if (responses[i]["ErrorCode"] != null)
                            failed.Add(batch[i]);
                    }
                    if (failed.Count > 0)
                    {
                        Debug.LogWarning($"[Analytics] Firehose failed {failed.Count}/{batch.Count} records; will retry.");
                        Requeue(failed);
                    }
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Analytics] Flush failed: " + e.Message);
                Requeue(batch);
            }
            finally
            {
                _flushing = false;
            }
        }

        static void Requeue(List<GameEvent> events)
        {
            if (events == null || events.Count == 0) return;
            var space = MaxQueueSize - Queue.Count;
            if (space <= 0) return;
            var take = Math.Min(space, events.Count);
            Queue.InsertRange(0, events.GetRange(events.Count - take, take));
        }

        static async Task<TempCreds> GetCredentialsAsync(AwsConfig config)
        {
            var userId = AuthSession.UserId;
            if (_creds != null && _creds.ForUserId == userId && DateTime.UtcNow < _creds.ExpiresAtUtc.AddMinutes(-2))
                return _creds;

            var region = config.region.Trim();
            var endpoint = $"https://cognito-identity.{region}.amazonaws.com/";
            var providerKey = $"cognito-idp.{region}.amazonaws.com/{config.cognitoUserPoolId.Trim()}";
            var logins = new JObject { [providerKey] = AuthSession.IdToken };

            if (string.IsNullOrEmpty(_identityId) || _identityForUserId != userId)
            {
                var idResp = await CognitoIdentityCall(endpoint, "AWSCognitoIdentityService.GetId", new JObject
                {
                    ["IdentityPoolId"] = config.cognitoIdentityPoolId.Trim(),
                    ["Logins"] = logins
                });
                if (idResp == null) return null;
                _identityId = (string)idResp["IdentityId"];
                _identityForUserId = userId;
            }

            var credResp = await CognitoIdentityCall(endpoint, "AWSCognitoIdentityService.GetCredentialsForIdentity", new JObject
            {
                ["IdentityId"] = _identityId,
                ["Logins"] = logins
            });
            if (credResp?["Credentials"] is not JObject c) return null;

            var expUnix = (double?)c["Expiration"] ?? 0;
            _creds = new TempCreds
            {
                AccessKeyId = (string)c["AccessKeyId"],
                SecretKey = (string)c["SecretKey"],
                SessionToken = (string)c["SessionToken"],
                ExpiresAtUtc = expUnix > 0 ? DateTimeOffset.FromUnixTimeSeconds((long)expUnix).UtcDateTime : DateTime.UtcNow.AddMinutes(45),
                ForUserId = userId
            };
            return _creds;
        }

        static async Task<JObject> CognitoIdentityCall(string endpoint, string target, JObject body)
        {
            var headers = new Dictionary<string, string>
            {
                ["Content-Type"] = "application/x-amz-json-1.1",
                ["X-Amz-Target"] = target
            };
            var resp = await WebRequestAsync.PostJsonAsync(endpoint, body.ToString(Formatting.None), headers);
            if (resp.Status < 200 || resp.Status >= 300)
            {
                Debug.LogWarning($"[Analytics] {target} HTTP {resp.Status}: {resp.Error}");
                return null;
            }
            return JObject.Parse(resp.Body);
        }
    }
}
