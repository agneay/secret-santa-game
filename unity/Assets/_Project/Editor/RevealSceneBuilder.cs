using SecretSanta.Features.Reveal;
using SecretSanta.Ui;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UI;
using static SecretSanta.EditorTools.UiBuilder;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Builds Assets/_Project/Scenes/Reveal.unity from code.
    /// Menu: Secret Santa > Rebuild Reveal Scene.
    /// </summary>
    public static class RevealSceneBuilder
    {
        public const string ScenePath = "Assets/_Project/Scenes/Reveal.unity";

        [MenuItem("Secret Santa/Rebuild Reveal Scene")]
        public static void BuildFromMenu()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Build();
        }

        public static void Build()
        {
            var (scene, canvasGo) = NewUiScene();
            var backdrop = canvasGo.transform.Find("WinterWorkshopBackdrop");
            if (backdrop != null) backdrop.GetComponent<Image>().color = new Color(0.36f, 0.48f, 0.64f, 1f);

            var card = GlassCardPanel("Card", canvasGo.transform, padding: 44, spacing: 22);
            var cardRect = (RectTransform)card.transform;
            cardRect.anchorMin = cardRect.anchorMax = cardRect.pivot = new Vector2(0.5f, 0.5f);
            cardRect.sizeDelta = new Vector2(780, 0);
            card.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;

            var groupTitle = OnGlass(Label("GroupTitle", card.transform, "Reveal Night", 26, FontStyle.Italic), new Color(0.78f, 0.9f, 0.98f));
            var heading = OnGlass(Label("Heading", card.transform, "Secret Santa Reveal", 46, FontStyle.Bold), Gold);
            var receiver = OnGlass(Label("Receiver", card.transform, "", 34, FontStyle.Bold));
            receiver.GetComponent<LayoutElement>().minHeight = 90;
            var voiceStatus = OnGlass(Label("VoiceStatus", card.transform, "", 22, FontStyle.Italic), new Color(0.78f, 0.92f, 0.98f));

            var row = Group("Buttons", card.transform, true, 16);
            var revealBtn = Btn("Reveal", row.transform, "Unwrap Match");
            revealBtn.GetComponent<Image>().color = new Color(0.14f, 0.48f, 0.74f, 0.95f);
            var replayBtn = Btn("ReplayVoice", row.transform, "Replay Voice", 210);
            var partyBtn = Btn("JoinParty", row.transform, "Join Live Party");
            var backBtn = Btn("Back", card.transform, "Back to Lobby");
            backBtn.GetComponent<Image>().color = new Color(0.18f, 0.28f, 0.38f, 0.92f);

            var status = OnGlass(Label("Status", card.transform, "", 22));

            var burst = canvasGo.AddComponent<IceBurstTransition>();
            burst.card = cardRect;

            var screen = canvasGo.AddComponent<RevealScreen>();
            screen.groupTitleText = groupTitle;
            screen.revealHeadingText = heading;
            screen.receiverNameText = receiver;
            screen.voiceStatusText = voiceStatus;
            screen.statusText = status;
            screen.revealButton = revealBtn;
            screen.replayVoiceButton = replayBtn;
            screen.joinPartyButton = partyBtn;
            screen.backToLobbyButton = backBtn;
            screen.iceBurst = burst;

            SaveScene(scene, ScenePath, 2);
        }
    }
}
