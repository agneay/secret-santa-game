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

            // Sign in / sign up
            var credentials = Group("CredentialsPanel", card.transform, false, 14);
            var nameInput = Input("Name", credentials.transform, "Display name (for new accounts)", InputField.ContentType.Name);
            var email = Input("Email", credentials.transform, "Email", InputField.ContentType.EmailAddress);
            var password = Input("Password", credentials.transform, "Password", InputField.ContentType.Password);
            var row1 = Row("Buttons", credentials.transform, 520f, 14);
            var signIn = Btn("SignIn", row1.transform, "Sign in", look: ButtonLook.Gold);
            var signUp = Btn("SignUp", row1.transform, "Create account", look: ButtonLook.Berry);
            signUp.gameObject.AddComponent<FrostShatterOnClick>();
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

            // Signed in
            var signedIn = Group("SignedInPanel", card.transform, false, 14);
            var user = OnGlass(Label("User", signedIn.transform, "", 26));
            user.GetComponent<LayoutElement>().minHeight = 120;
            var row3 = Row("Buttons", signedIn.transform, 520f, 14);
            var continueBtn = Btn("Continue", row3.transform, "Continue", look: ButtonLook.Gold);
            continueBtn.gameObject.AddComponent<Pulse>();
            var signOut = Btn("SignOut", row3.transform, "Sign out", look: ButtonLook.Glass);
            Entrance(signedIn);

            var status = OnGlass(Label("Status", card.transform, "", 22, FontStyle.Italic));
            status.GetComponent<LayoutElement>().minHeight = 44;

            // Wire the screen
            var screen = canvasGo.AddComponent<SignInScreen>();
            screen.nameInput = nameInput;
            screen.emailInput = email;
            screen.passwordInput = password;
            screen.codeInput = code;
            screen.newPasswordInput = newPwInput;
            screen.signInButton = signIn;
            screen.signUpButton = signUp;
            screen.confirmButton = confirmBtn;
            screen.resendButton = resend;
            screen.backButton = back;
            screen.newPasswordButton = setPw;
            screen.continueButton = continueBtn;
            screen.signOutButton = signOut;
            screen.credentialsPanel = credentials;
            screen.confirmPanel = confirm;
            screen.newPasswordPanel = newPw;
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
            signedIn.SetActive(false);

            SaveScene(scene, ScenePath, 0);
        }
    }
}
