using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace SecretSanta.Auth
{
    /// <summary>
    /// Stand-in for Cognito until Agneay's sandbox is up. Same flow: sign up, confirm with a
    /// code (always 123456), sign in. Accounts last until you stop Play mode.
    /// </summary>
    public sealed class MockAuthService : IAuthService
    {
        public const string MockCode = "123456";

        sealed class MockUser
        {
            public string Password;
            public string Name;
            public bool Confirmed;
        }

        static readonly Dictionary<string, MockUser> Users = new Dictionary<string, MockUser>(StringComparer.OrdinalIgnoreCase);

        public bool IsMock => true;

        public Task<AuthResult> SignUpAsync(string email, string password, string displayName)
        {
            if (Users.ContainsKey(email))
                return Done(AuthResult.Fail("An account with this email already exists."));
            Users[email] = new MockUser { Password = password, Name = displayName };
            return Done(AuthResult.Confirm($"Mock mode: your code is {MockCode}."));
        }

        public Task<AuthResult> ConfirmSignUpAsync(string email, string code)
        {
            if (!Users.TryGetValue(email, out var user)) return Done(AuthResult.Fail("No account with this email."));
            if (code != MockCode) return Done(AuthResult.Fail("Wrong code. (Mock mode: it's " + MockCode + ".)"));
            user.Confirmed = true;
            return Done(AuthResult.Ok("Account confirmed."));
        }

        public Task<AuthResult> ResendCodeAsync(string email) =>
            Done(AuthResult.Confirm($"Mock mode: your code is still {MockCode}."));

        public Task<AuthResult> SignInAsync(string email, string password)
        {
            if (!Users.TryGetValue(email, out var user) || user.Password != password)
                return Done(AuthResult.Fail("Incorrect username or password."));
            if (!user.Confirmed)
                return Done(AuthResult.Confirm("Confirm your account with the code first."));

            AuthSession.SetTokens(FakeIdToken(email, user.Name), "mock-access-token", "mock-refresh-token", 3600);
            return Done(AuthResult.Ok("Signed in (mock)."));
        }

        public Task<AuthResult> CompleteNewPasswordAsync(string newPassword) =>
            Done(AuthResult.Fail("Mock accounts never need a new password."));

        public Task<AuthResult> ForgotPasswordAsync(string email)
        {
            if (!Users.ContainsKey(email))
                return Done(AuthResult.Fail("No account with this email."));
            return Done(AuthResult.Ok($"Mock mode: your reset code is {MockCode}."));
        }

        public Task<AuthResult> ConfirmForgotPasswordAsync(string email, string code, string newPassword)
        {
            if (!Users.TryGetValue(email, out var user))
                return Done(AuthResult.Fail("No account with this email."));
            if (code != MockCode)
                return Done(AuthResult.Fail("Wrong code. (Mock mode: it's " + MockCode + ".)"));
            user.Password = newPassword;
            user.Confirmed = true;
            return Done(AuthResult.Ok("Password reset (mock). You can sign in now."));
        }

        public Task<AuthResult> RefreshAsync()
        {
            if (!AuthSession.IsSignedIn) return Done(AuthResult.Fail("Not signed in."));
            AuthSession.SetTokens(FakeIdToken(AuthSession.Email, AuthSession.DisplayName), "mock-access-token", null, 3600);
            return Done(AuthResult.Ok("Refreshed (mock)."));
        }

        public void SignOut() => AuthSession.Clear();

        static Task<AuthResult> Done(AuthResult r) => Task.FromResult(r);

        static string FakeIdToken(string email, string name)
        {
            var header = new JObject { ["alg"] = "none", ["typ"] = "JWT" };
            var payload = new JObject
            {
                ["sub"] = "mock-" + email.ToLowerInvariant(),
                ["email"] = email,
                ["name"] = name ?? "",
                ["exp"] = DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeSeconds()
            };
            return Jwt.ToBase64Url(header.ToString()) + "." + Jwt.ToBase64Url(payload.ToString()) + ".";
        }
    }
}
