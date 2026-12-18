using System;
using System.Text;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace SecretSanta.Auth
{
    /// <summary>
    /// The signed-in player's tokens, kept in memory only for this session (never written to disk).
    /// </summary>
    public static class AuthSession
    {
        public static string IdToken { get; private set; }
        public static string AccessToken { get; private set; }
        public static string RefreshToken { get; private set; }
        public static DateTime ExpiresAtUtc { get; private set; }
        public static string UserId { get; private set; }   // Cognito "sub"
        public static string Email { get; private set; }
        public static string DisplayName { get; private set; }

        public static bool IsSignedIn => !string.IsNullOrEmpty(IdToken);
        public static bool NeedsRefresh => IsSignedIn && DateTime.UtcNow > ExpiresAtUtc.AddMinutes(-5);

        public static event Action Changed;

        /// <summary>Stores the AuthenticationResult block from Cognito.</summary>
        internal static void SetTokens(string idToken, string accessToken, string refreshToken, int expiresInSeconds)
        {
            IdToken = idToken;
            AccessToken = accessToken;
            if (!string.IsNullOrEmpty(refreshToken)) RefreshToken = refreshToken; // refresh responses omit it
            ExpiresAtUtc = DateTime.UtcNow.AddSeconds(expiresInSeconds > 0 ? expiresInSeconds : 3600);

            var claims = Jwt.DecodePayload(idToken);
            UserId = (string)claims["sub"];
            Email = (string)claims["email"];
            DisplayName = (string)claims["name"];

            Debug.Log($"[Auth] Signed in (user id {UserId})");
            Changed?.Invoke();
        }

        public static void Clear()
        {
            IdToken = AccessToken = RefreshToken = UserId = Email = DisplayName = null;
            ExpiresAtUtc = default;
            Changed?.Invoke();
        }
    }

    internal static class Jwt
    {
        public static JObject DecodePayload(string jwt)
        {
            if (string.IsNullOrEmpty(jwt)) return new JObject();
            var parts = jwt.Split('.');
            if (parts.Length < 2) return new JObject();
            try
            {
                return JObject.Parse(Encoding.UTF8.GetString(FromBase64Url(parts[1])));
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Auth] Could not read ID token claims: " + e.Message);
                return new JObject();
            }
        }

        public static string ToBase64Url(string text) =>
            Convert.ToBase64String(Encoding.UTF8.GetBytes(text)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

        static byte[] FromBase64Url(string s)
        {
            s = s.Replace('-', '+').Replace('_', '/');
            switch (s.Length % 4)
            {
                case 2: s += "=="; break;
                case 3: s += "="; break;
            }
            return Convert.FromBase64String(s);
        }
    }
}
