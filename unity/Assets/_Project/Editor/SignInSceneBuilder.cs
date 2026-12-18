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

            // Card in the middle of the screen
            var card = GlassCardPanel("Card", canvasGo.transform, padding: 40, spacing: 20);
            var cardRect = (RectTransform)card.transform;
            cardRect.anchorMin = cardRect.anchorMax = cardRect.pivot = new Vector2(0.5f, 0.5f);
            cardRect.sizeDelta = new Vector2(760, 0);
            card.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;

            var title = OnGlass(Label("Title", card.transform, "Secret Santa", 52, FontStyle.Bold), Gold);
            OnGlass(Label("Subtitle", card.transform, "Gather your favourite people. Make the reveal magical.", 22,
                FontStyle.Italic));
            var mode = OnGlass(Label("Mode", card.transform, "", 22, FontStyle.Italic), new Color(0.78f, 0.9f, 0.98f));

            // Sign in / sign up
            var credentials = Group("CredentialsPanel", card.transform, false);
            var nameInput = OnGlass(Input("Name", credentials.transform, "Display name (for new accounts)", InputField.ContentType.Name));
            var email = OnGlass(Input("Email", credentials.transform, "Email", InputField.ContentType.EmailAddress));
            var password = OnGlass(Input("Password", credentials.transform, "Password", InputField.ContentType.Password));
            var row1 = Group("Buttons", credentials.transform, true);
            var signIn = Btn("SignIn", row1.transform, "Sign in");
            var signUp = Btn("SignUp", row1.transform, "Create account");
            signUp.GetComponent<Image>().color = new Color(0.14f, 0.48f, 0.74f, 0.95f);
            signUp.gameObject.AddComponent<FrostShatterOnClick>();


            // Confirm code
            var confirm = Group("ConfirmPanel", card.transform, false);
            OnGlass(Label("ConfirmHint", confirm.transform, "Enter the code we emailed you"));
            var code = OnGlassInput("Code", confirm.transform, "6-digit code", InputField.ContentType.IntegerNumber);
            var row2 = Group("Buttons", confirm.transform, true);
            var confirmBtn = Btn("Confirm", row2.transform, "Confirm");
            var resend = Btn("Resend", row2.transform, "Resend code");
            var back = Btn("Back", confirm.transform, "Back");

            // First-time password for admin-created test users
            var newPw = Group("NewPasswordPanel", card.transform, false);
            OnGlass(Label("NewPasswordHint", newPw.transform, "Choose a new password"));
            var newPwInput = OnGlassInput("NewPassword", newPw.transform, "New password", InputField.ContentType.Password);
            var setPw = Btn("SetPassword", newPw.transform, "Set password and sign in");

            // Signed in
            var signedIn = Group("SignedInPanel", card.transform, false);
            var user = OnGlass(Label("User", signedIn.transform, ""));
            user.GetComponent<LayoutElement>().minHeight = 130;
            var row3 = Group("Buttons", signedIn.transform, true);
            var continueBtn = Btn("Continue", row3.transform, "Continue");
            var signOut = Btn("SignOut", row3.transform, "Sign out");

            var status = OnGlass(Label("Status", card.transform, "", 23));
            status.GetComponent<LayoutElement>().minHeight = 60;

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

            confirm.SetActive(false);
            newPw.SetActive(false);
            signedIn.SetActive(false);

            SaveScene(scene, ScenePath, 0);
        }

        static InputField OnGlassInput(string name, Transform parent, string placeholder, InputField.ContentType type) =>
            OnGlass(Input(name, parent, placeholder, type));

    }
}
