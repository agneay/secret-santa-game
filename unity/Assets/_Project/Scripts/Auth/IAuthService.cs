using System.Threading.Tasks;
using SecretSanta.Config;

namespace SecretSanta.Auth
{
    public enum AuthStatus
    {
        Success,
        NeedsConfirmation,   // sign-up done, waiting for the emailed code
        NeedsNewPassword,    // admin-created test user must set a password first
        Error
    }

    public sealed class AuthResult
    {
        public AuthStatus Status { get; }
        public string Message { get; }

        AuthResult(AuthStatus status, string message)
        {
            Status = status;
            Message = message;
        }

        public static AuthResult Ok(string message) => new AuthResult(AuthStatus.Success, message);
        public static AuthResult Confirm(string message) => new AuthResult(AuthStatus.NeedsConfirmation, message);
        public static AuthResult NewPassword(string message) => new AuthResult(AuthStatus.NeedsNewPassword, message);
        public static AuthResult Fail(string message) => new AuthResult(AuthStatus.Error, message);
    }

    public interface IAuthService
    {
        bool IsMock { get; }
        Task<AuthResult> SignUpAsync(string email, string password, string displayName);
        Task<AuthResult> ConfirmSignUpAsync(string email, string code);
        Task<AuthResult> ResendCodeAsync(string email);
        Task<AuthResult> SignInAsync(string email, string password);
        Task<AuthResult> CompleteNewPasswordAsync(string newPassword);
        Task<AuthResult> ForgotPasswordAsync(string email);
        Task<AuthResult> ConfirmForgotPasswordAsync(string email, string code, string newPassword);
        Task<AuthResult> RefreshAsync();
        void SignOut();
    }

    public static class AuthServiceFactory
    {
        public static IAuthService Create(AwsConfig config) =>
            config.UseMock ? new MockAuthService() : (IAuthService)new CognitoAuthService(config);
    }
}
