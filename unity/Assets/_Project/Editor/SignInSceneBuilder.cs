using SecretSanta.Features.SignIn;
using SecretSanta.Ui;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UI;
using static SecretSanta.EditorTools.UiBuilder;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Builds Assets/_Project/Scenes/SignIn.unity from code so the layout is reproducible.
    /// Menu: Secret Santa > Rebuild SignIn Scene.
    /// </summary>
    public static class SignInSceneBuilder
    {
        public const string ScenePath = "Assets/_Project/Scenes/SignIn.unity";

        [MenuItem("Secret Santa/Rebuild SignIn Scene")]
        public static void BuildFromMenu()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Build();
        }

        public static void Build()
        {
            var (scene, canvasGo) = NewUiScene();

            // Icy card, centred, max 760 wide, scaled to fit short screens
            var card = GlassCardPanel("Card", canvasGo.transform, padding: 44, spacing: 18);
            var cardRect = (RectTransform)card.transform;
            card.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            Frame(canvasGo.transform, cardRect, 760f);

            var header = Group("Header", card.transform, false, 2);
            Title("Title", header.transform, "Secret Santa", 96);
            OnGlass(Label("Subtitle", header.transform, "Gather your favourite people. Make the reveal magical.", 24,
                FontStyle.Italic), UiPalette.Frost);
            var mode = OnGlass(Label("Mode", header.transform, "", 18, FontStyle.Italic), new Color(0.7f, 0.86f, 0.98f, 0.8f));
            Entrance(header, UiEntrance.Mode.Stagger, 0.1f);

            // Sign in / create account: one form, two modes (SignInScreen.SetMode). Sign in shows email,
            // password and "Forgot password?"; create account adds the name field and asks for a new password.
            var credentials = Group("CredentialsPanel", card.transform, false, 14);
            var formTitle = Heading("FormTitle", credentials.transform, "Welcome back", 30, TextAnchor.MiddleCenter);
            var nameInput = Input("Name", credentials.transform, "Your name (shown to your group)", InputField.ContentType.Name);
            var email = Input("Email", credentials.transform, "Email", InputField.ContentType.EmailAddress);
            var password = Input("Password", credentials.transform, "Password", InputField.ContentType.Password);
            var signIn = Btn("SignIn", credentials.transform, "Sign in", look: ButtonLook.Gold);
            var signUp = Btn("SignUp", credentials.transform, "Create account", look: ButtonLook.Berry);
            signUp.gameObject.AddComponent<FrostShatterOnClick>();
            var links = Row("Links", credentials.transform, 520f, 12);
            var switchMode = Btn("SwitchMode", links.transform, "New here? Create an account", look: ButtonLook.Glass);
            var forgotBtn = Btn("ForgotPassword", links.transform, "Forgot password?", look: ButtonLook.Glass);
            foreach (var link in new[] { switchMode, forgotBtn })
            {
                Layout(link.gameObject, preferredHeight: 52);
                link.GetComponent<ButtonSkin>().shine = false;
                link.GetComponentInChildren<Text>().fontSize = 21;
            }
            // the account link gets most of the row so it stays on one line
            Layout(switchMode.gameObject, flexibleWidth: 1.8f);
            Layout(forgotBtn.gameObject, flexibleWidth: 1f);
            Entrance(credentials, UiEntrance.Mode.Stagger, 0.25f);

            // Confirm code
            var confirm = Group("ConfirmPanel", card.transform, false, 14);
            OnGlass(Label("ConfirmHint", confirm.transform, "Enter the code we emailed you", 26));
            var code = Input("Code", confirm.transform, "6-digit code", InputField.ContentType.IntegerNumber);
            var spamNote = OnGlass(Label("ConfirmNote", confirm.transform,
                "The code can take up to a minute. Check Spam or Promotions for an email from no-reply@verificationemail.com.",
                18, FontStyle.Italic), MutedText);
            spamNote.GetComponent<LayoutElement>().minHeight = 40;
            var row2 = Row("Buttons", confirm.transform, 520f, 14);
            var confirmBtn = Btn("Confirm", row2.transform, "Confirm", look: ButtonLook.Gold);
            var resend = Btn("Resend", row2.transform, "Resend code", look: ButtonLook.Ice);
            var back = Btn("Back", confirm.transform, "Back", look: ButtonLook.Glass);
            Entrance(confirm);

            // First-time password for admin-created test users
            var newPw = Group("NewPasswordPanel", card.transform, false, 14);
            OnGlass(Label("NewPasswordHint", newPw.transform, "Choose a new password", 26));
            var newPwInput = Input("NewPassword", newPw.transform, "New password", InputField.ContentType.Password);
            var setPw = Btn("SetPassword", newPw.transform, "Set password and sign in", look: ButtonLook.Gold);
            Entrance(newPw);

            // Forgot password
            var forgot = Group("ForgotPasswordPanel", card.transform, false, 14);
            OnGlass(Label("ForgotHint", forgot.transform, "Enter the reset code we emailed you", 26));
            var resetCode = Input("ResetCode", forgot.transform, "6-digit reset code", InputField.ContentType.IntegerNumber);
            var resetNewPw = Input("ResetNewPassword", forgot.transform, "New password (8+ chars)", InputField.ContentType.Password);
            var rowForgot = Row("Buttons", forgot.transform, 520f, 14);
            var confirmResetBtn = Btn("ConfirmReset", rowForgot.transform, "Reset password", look: ButtonLook.Gold);
            var forgotBackBtn = Btn("ForgotBack", rowForgot.transform, "Back", look: ButtonLook.Glass);
            Entrance(forgot);

            // Signed in
            var signedIn = Group("SignedInPanel", card.transform, false, 14);
            var user = OnGlass(Label("User", signedIn.transform, "", 26));
            user.GetComponent<LayoutElement>().minHeight = 120;
            var row3 = Row("Buttons", signedIn.transform, 520f, 14);
            var continueBtn = Btn("Continue", row3.transform, "Continue", look: ButtonLook.Gold);
            continueBtn.gameObject.AddComponent<Pulse>();
            var signOut = Btn("SignOut", row3.transform, "Sign out", look: ButtonLook.Glass);
            Entrance(signedIn);

            var status = OnGlass(Label("Status", card.transform, "", 20, FontStyle.Italic));
            status.GetComponent<LayoutElement>().minHeight = 68;

            // Wire the screen
            var screen = canvasGo.AddComponent<SignInScreen>();
            screen.nameInput = nameInput;
            screen.emailInput = email;
            screen.passwordInput = password;
            screen.codeInput = code;
            screen.newPasswordInput = newPwInput;
            screen.resetCodeInput = resetCode;
            screen.resetNewPasswordInput = resetNewPw;
            screen.signInButton = signIn;
            screen.signUpButton = signUp;
            screen.forgotPasswordButton = forgotBtn;
            screen.confirmButton = confirmBtn;
            screen.resendButton = resend;
            screen.backButton = back;
            screen.newPasswordButton = setPw;
            screen.confirmResetButton = confirmResetBtn;
            screen.forgotBackButton = forgotBackBtn;
            screen.continueButton = continueBtn;
            screen.signOutButton = signOut;
            screen.switchModeButton = switchMode;
            screen.formTitleText = formTitle;
            screen.credentialsPanel = credentials;
            screen.confirmPanel = confirm;
            screen.newPasswordPanel = newPw;
            screen.forgotPasswordPanel = forgot;
            screen.signedInPanel = signedIn;
            screen.modeText = mode;
            screen.statusText = status;
            screen.userText = user;

            // Sign-up success shatters the card into ice and re-forms it on the next panel
            var burst = canvasGo.AddComponent<IceBurstTransition>();
            burst.card = cardRect;
            screen.iceBurst = burst;
            var backdrop = canvasGo.transform.Find("WinterWorkshopBackdrop");
            if (backdrop != null) screen.backdropImage = backdrop.GetComponent<Image>();
            screen.postSignUpBackdropTint = new Color(0.78f, 0.9f, 1f, 1f);

            confirm.SetActive(false);
            newPw.SetActive(false);
            forgot.SetActive(false);
            signedIn.SetActive(false);

            SaveScene(scene, ScenePath, 0);
        }
    }
}
