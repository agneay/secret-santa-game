using System.Collections.Generic;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SecretSanta.Config;
using SecretSanta.Net;

namespace SecretSanta.Auth
{
    /// <summary>
    /// Cognito user pool sign-up and sign-in over the plain Cognito JSON API (HTTPS POST,
    /// no AWS signing). Works on WebGL and Android because it only uses UnityWebRequest.
    /// Needs an app client with no client secret and ALLOW_USER_PASSWORD_AUTH enabled.
    /// </summary>
    public sealed class CognitoAuthService : IAuthService
    {
        readonly AwsConfig _config;
        readonly string _endpoint;

        string _challengeSession;   // for NEW_PASSWORD_REQUIRED
        string _challengeUsername;

        public CognitoAuthService(AwsConfig config)
        {
            _config = config;
            _endpoint = $"https://cognito-idp.{config.region.Trim()}.amazonaws.com/";
        }

        public bool IsMock => false;

        public async Task<AuthResult> SignUpAsync(string email, string password, string displayName)
        {
            var (body, error) = await Call("SignUp", new JObject
            {
                ["ClientId"] = _config.cognitoAppClientId,
                ["Username"] = email,
                ["Password"] = password,
                ["UserAttributes"] = new JArray(
                    new JObject { ["Name"] = "email", ["Value"] = email },
                    new JObject { ["Name"] = "name", ["Value"] = displayName })
            });
            if (error != null) return error;

            return (bool?)body["UserConfirmed"] == true
                ? AuthResult.Ok("Account created. You can sign in now.")
                : AuthResult.Confirm("We emailed you a code. Enter it to confirm your account.");
        }

        public async Task<AuthResult> ConfirmSignUpAsync(string email, string code)
        {
            var (_, error) = await Call("ConfirmSignUp", new JObject
            {
                ["ClientId"] = _config.cognitoAppClientId,
                ["Username"] = email,
                ["ConfirmationCode"] = code
            });
            return error ?? AuthResult.Ok("Account confirmed.");
        }

        public async Task<AuthResult> ResendCodeAsync(string email)
        {
            var (_, error) = await Call("ResendConfirmationCode", new JObject
            {
                ["ClientId"] = _config.cognitoAppClientId,
                ["Username"] = email
            });
            return error ?? AuthResult.Confirm("A new code is on its way.");
        }

        public async Task<AuthResult> SignInAsync(string email, string password)
        {
            var (body, error) = await Call("InitiateAuth", new JObject
            {
                ["AuthFlow"] = "USER_PASSWORD_AUTH",
                ["ClientId"] = _config.cognitoAppClientId,
                ["AuthParameters"] = new JObject { ["USERNAME"] = email, ["PASSWORD"] = password }
            });
            if (error != null) return error;
            return HandleAuthResponse(body, email);
        }

        public async Task<AuthResult> CompleteNewPasswordAsync(string newPassword)
        {
            if (string.IsNullOrEmpty(_challengeSession))
                return AuthResult.Fail("Sign in again first.");

            var (body, error) = await Call("RespondToAuthChallenge", new JObject
            {
                ["ChallengeName"] = "NEW_PASSWORD_REQUIRED",
                ["ClientId"] = _config.cognitoAppClientId,
                ["Session"] = _challengeSession,
                ["ChallengeResponses"] = new JObject
                {
                    ["USERNAME"] = _challengeUsername,
                    ["NEW_PASSWORD"] = newPassword
                }
            });
            if (error != null) return error;
            return HandleAuthResponse(body, _challengeUsername);
        }

        public async Task<AuthResult> ForgotPasswordAsync(string email)
        {
            var (_, error) = await Call("ForgotPassword", new JObject
            {
                ["ClientId"] = _config.cognitoAppClientId,
                ["Username"] = email
            });
            return error ?? AuthResult.Ok("We emailed you a reset code (it can take a minute; check Spam or Promotions too).");
        }

        public async Task<AuthResult> ConfirmForgotPasswordAsync(string email, string code, string newPassword)
        {
            var (_, error) = await Call("ConfirmForgotPassword", new JObject
            {
                ["ClientId"] = _config.cognitoAppClientId,
                ["Username"] = email,
                ["ConfirmationCode"] = code,
                ["Password"] = newPassword
            });
            return error ?? AuthResult.Ok("Password reset. You can sign in now.");
        }

        public async Task<AuthResult> RefreshAsync()
        {
            if (string.IsNullOrEmpty(AuthSession.RefreshToken))
                return AuthResult.Fail("No refresh token. Sign in again.");

            var (body, error) = await Call("InitiateAuth", new JObject
            {
                ["AuthFlow"] = "REFRESH_TOKEN_AUTH",
                ["ClientId"] = _config.cognitoAppClientId,
                ["AuthParameters"] = new JObject { ["REFRESH_TOKEN"] = AuthSession.RefreshToken }
            });
            if (error != null) return error;
            return HandleAuthResponse(body, AuthSession.Email);
        }

        public void SignOut()
        {
            _challengeSession = _challengeUsername = null;
            AuthSession.Clear();
        }

        AuthResult HandleAuthResponse(JObject body, string username)
        {
            if (body["AuthenticationResult"] is JObject r)
            {
                _challengeSession = _challengeUsername = null;
                AuthSession.SetTokens(
                    (string)r["IdToken"], (string)r["AccessToken"], (string)r["RefreshToken"],
                    (int?)r["ExpiresIn"] ?? 3600);
                return AuthResult.Ok("Signed in.");
            }

            var challenge = (string)body["ChallengeName"];
            if (challenge == "NEW_PASSWORD_REQUIRED")
            {
                _challengeSession = (string)body["Session"];
                _challengeUsername = (string)body["ChallengeParameters"]?["USER_ID_FOR_SRP"] ?? username;
                return AuthResult.NewPassword("This account needs a new password before first sign-in.");
            }

            return AuthResult.Fail($"Cognito asked for '{challenge}', which this client doesn't handle yet.");
        }

        async Task<(JObject body, AuthResult error)> Call(string action, JObject payload)
        {
            var headers = new Dictionary<string, string>
            {
                ["Content-Type"] = "application/x-amz-json-1.1",
                ["X-Amz-Target"] = "AWSCognitoIdentityProviderService." + action
            };

            var resp = await WebRequestAsync.PostJsonAsync(_endpoint, payload.ToString(Formatting.None), headers);
            if (resp.IsNetworkError)
                return (null, AuthResult.Fail($"Can't reach Cognito. Check your connection. ({resp.Error})"));

            JObject json;
            try
            {
                json = string.IsNullOrEmpty(resp.Body) ? new JObject() : JObject.Parse(resp.Body);
            }
            catch (JsonException)
            {
                return (null, AuthResult.Fail($"Unexpected answer from Cognito (HTTP {resp.Status})."));
            }

            return resp.Status >= 400 ? (null, ToError(json)) : (json, null);
        }

        static AuthResult ToError(JObject json)
        {
            var type = (string)json["__type"] ?? "";
            var hash = type.LastIndexOf('#');
            if (hash >= 0) type = type.Substring(hash + 1);
            var message = (string)json["message"] ?? (string)json["Message"] ?? type;

            if (type == "UserNotConfirmedException")
                return AuthResult.Confirm("Confirm your account with the emailed code first.");
            if (message.Contains("USER_PASSWORD_AUTH"))
                return AuthResult.Fail("The Cognito app client must allow USER_PASSWORD_AUTH (ask Agneay).");
            if (message.Contains("SECRET_HASH"))
                return AuthResult.Fail("The Cognito app client has a client secret. Unity needs one without (ask Agneay).");
            return AuthResult.Fail(message);
        }
    }
}
