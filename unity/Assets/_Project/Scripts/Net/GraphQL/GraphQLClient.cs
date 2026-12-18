using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SecretSanta.Auth;
using UnityEngine;

namespace SecretSanta.Net.GraphQL
{
    /// <summary>A GraphQL or network failure, with a message that is fine to show the player.</summary>
    public sealed class ApiException : Exception
    {
        public string ErrorType { get; }
        public bool IsAuthError { get; }

        public ApiException(string message, string errorType = null, bool isAuthError = false) : base(message)
        {
            ErrorType = errorType;
            IsAuthError = isAuthError;
        }
    }

    /// <summary>
    /// Queries and mutations against AppSync over HTTPS, signed with the Cognito ID token.
    /// Uses UnityWebRequest only, so it runs on WebGL and Android.
    /// </summary>
    public sealed class GraphQLClient
    {
        readonly string _url;
        readonly IAuthService _auth;

        public GraphQLClient(string graphqlUrl, IAuthService auth)
        {
            _url = graphqlUrl.Trim();
            _auth = auth;
        }

        public string Url => _url;

        /// <summary>
        /// Runs a query or mutation and returns data[field] converted to T.
        /// Throws ApiException on network, auth or GraphQL errors.
        /// </summary>
        public async Task<T> ExecuteAsync<T>(string document, object variables, string field)
        {
            var data = await ExecuteAsync(document, variables);
            var token = data[field];
            if (token == null || token.Type == JTokenType.Null) return default;
            return token.ToObject<T>();
        }

        public async Task<JObject> ExecuteAsync(string document, object variables)
        {
            var body = new JObject { ["query"] = document };
            if (variables != null) body["variables"] = JObject.FromObject(variables);
            var json = body.ToString(Formatting.None);

            var resp = await Post(json);
            if (resp.Status == 401 || (resp.Status == 403 && LooksLikeExpiredToken(resp.Body)))
            {
                // The token may have expired between our check and the call. Refresh once and retry.
                var refreshed = await _auth.RefreshAsync();
                if (refreshed.Status != AuthStatus.Success)
                    throw new ApiException("Your session has expired. Sign in again.", "Unauthorized", true);
                resp = await Post(json);
            }

            if (resp.IsNetworkError)
                throw new ApiException("Can't reach the game server. Check your connection.", "Network");

            JObject parsed;
            try
            {
                parsed = JObject.Parse(resp.Body ?? "");
            }
            catch (JsonException)
            {
                throw new ApiException($"Unexpected answer from the game server (HTTP {resp.Status}).", "BadResponse");
            }

            if (parsed["errors"] is JArray errors && errors.Count > 0)
            {
                var first = errors[0];
                var type = (string)first["errorType"];
                var message = string.Join("; ", errors.Select(e => (string)e["message"]).Where(m => !string.IsNullOrEmpty(m)));
                Debug.LogWarning($"[GraphQL] {type}: {message}");
                throw new ApiException(string.IsNullOrEmpty(message) ? "The server returned an error." : message, type,
                    resp.Status == 401 || type == "UnauthorizedException");
            }

            if (resp.Status >= 400)
                throw new ApiException($"The game server returned HTTP {resp.Status}.", "Http" + resp.Status, resp.Status == 401);

            return parsed["data"] as JObject ?? new JObject();
        }

        /// <summary>A valid ID token, refreshed first if it is about to expire.</summary>
        public async Task<string> GetIdTokenAsync()
        {
            if (!AuthSession.IsSignedIn)
                throw new ApiException("You're not signed in.", "Unauthorized", true);

            if (AuthSession.NeedsRefresh)
            {
                var r = await _auth.RefreshAsync();
                if (r.Status != AuthStatus.Success)
                    throw new ApiException("Your session has expired. Sign in again.", "Unauthorized", true);
            }
            return AuthSession.IdToken;
        }

        async Task<HttpResponse> Post(string json)
        {
            var token = await GetIdTokenAsync();
            var headers = new Dictionary<string, string>
            {
                ["Content-Type"] = "application/json",
                ["Authorization"] = token   // Cognito user pool auth: the raw ID token, no "Bearer"
            };
            return await WebRequestAsync.PostJsonAsync(_url, json, headers);
        }

        static bool LooksLikeExpiredToken(string body) =>
            !string.IsNullOrEmpty(body) && body.IndexOf("expired", StringComparison.OrdinalIgnoreCase) >= 0;
    }
}
