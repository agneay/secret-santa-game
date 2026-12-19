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

            var card = GlassCardPanel("Card", canvasGo.transform, padding: 48, spacing: 20);
            var cardRect = (RectTransform)card.transform;
            card.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            Frame(canvasGo.transform, cardRect, 820f);

            var top = Group("Top", card.transform, false, 4);
            var groupTitle = OnGlass(Label("GroupTitle", top.transform, "Reveal Night", 24, FontStyle.Italic), UiPalette.Frost);
            var heading = Title("Heading", top.transform, "Secret Santa Reveal", 84);
            Entrance(top, UiEntrance.Mode.Stagger, 0.1f);

            // The big moment: the receiver's name, in a glowing plate
            var plate = CardPanel("ReceiverPlate", card.transform, padding: 26, spacing: 6);
            plate.GetComponent<GlassPanel>().fill = new Color(0.02f, 0.07f, 0.16f, 0.5f);
            var receiver = Label("Receiver", plate.transform, "", 46, FontStyle.Bold);
            receiver.font = DisplayFont;
            OnGlass(receiver);
            receiver.GetComponent<LayoutElement>().minHeight = 96;
            var voiceStatus = OnGlass(Label("VoiceStatus", plate.transform, "", 22, FontStyle.Italic), UiPalette.Frost);
            Entrance(plate, UiEntrance.Mode.Self, 0.3f);

            // After the unwrap: the giftee's wishlist and AI gift ideas for them (#46). Hidden until then.
            var giftee = CardPanel("GifteePanel", card.transform, padding: 22, spacing: 10);
            giftee.GetComponent<GlassPanel>().fill = new Color(0.02f, 0.07f, 0.16f, 0.45f);
            var gifteeHeading = Heading("GifteeHeading", giftee.transform, "What they're wishing for", 28, TextAnchor.MiddleLeft);
            var gifteeWishlist = OnGlass(Label("GifteeWishlist", giftee.transform, "", 24, FontStyle.Normal, TextAnchor.UpperLeft));
            var ideasBtn = Btn("GiftIdeas", giftee.transform, "Get gift ideas", look: ButtonLook.Gold);
            var ideasText = OnGlass(Label("GiftIdeasText", giftee.transform, "", 22, FontStyle.Normal, TextAnchor.UpperLeft));
            var aiNote = Label("GiftIdeasAiNotice", giftee.transform,
                "Ideas come from an AI (Google Gemini for now), from their wishlist and your group's budget. Use your own judgement!",
                17, FontStyle.Italic, TextAnchor.MiddleLeft);
            aiNote.color = MutedText;
            giftee.SetActive(false);

            var actions = Group("Actions", card.transform, false, 14);
            var row = Row("Buttons", actions.transform, 700f, 14);
            var revealBtn = Btn("Reveal", row.transform, "Unwrap match", look: ButtonLook.Gold);
            revealBtn.gameObject.AddComponent<Pulse>();
            var replayBtn = Btn("ReplayVoice", row.transform, "Replay voice", look: ButtonLook.Ice);
            var partyBtn = Btn("JoinParty", row.transform, "Join live party", look: ButtonLook.Berry);
            var backBtn = Btn("Back", actions.transform, "Back to lobby", look: ButtonLook.Glass);
            Entrance(actions, UiEntrance.Mode.Stagger, 0.45f);

            var status = OnGlass(Label("Status", card.transform, "", 22, FontStyle.Italic));
            status.GetComponent<LayoutElement>().minHeight = 40;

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
            screen.gifteePanel = giftee;
            screen.gifteeHeadingText = gifteeHeading;
            screen.gifteeWishlistText = gifteeWishlist;
            screen.giftIdeasButton = ideasBtn;
            screen.giftIdeasText = ideasText;

            SaveScene(scene, ScenePath, 2);
        }
    }
}
