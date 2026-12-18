using SecretSanta.Features.Party;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UI;
using static SecretSanta.EditorTools.UiBuilder;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Builds Assets/_Project/Scenes/Party.unity from code.
    /// Menu: Secret Santa > Rebuild Party Scene.
    /// </summary>
    public static class PartySceneBuilder
    {
        public const string ScenePath = "Assets/_Project/Scenes/Party.unity";

        [MenuItem("Secret Santa/Rebuild Party Scene")]
        public static void BuildFromMenu()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Build();
        }

        public static void Build()
        {
            var (scene, canvasGo) = NewUiScene();
            var backdrop = canvasGo.transform.Find("WinterWorkshopBackdrop");
            if (backdrop != null) backdrop.GetComponent<Image>().color = new Color(0.32f, 0.44f, 0.6f, 1f);

            var card = CardPanel("PartyCard", canvasGo.transform, padding: 36, spacing: 18);
            var cardRect = (RectTransform)card.transform;
            cardRect.anchorMin = cardRect.anchorMax = cardRect.pivot = new Vector2(0.5f, 0.5f);
            cardRect.sizeDelta = new Vector2(1080, 740);

            var header = Label("Header", card.transform, "Live Party", 42, FontStyle.Bold);
            header.color = Gold;
            var timer = Label("Timer", card.transform, "Connecting…", 30, FontStyle.Bold);
            timer.color = new Color(0.75f, 0.96f, 1f);

            var cols = Group("Columns", card.transform, true, 24);
            Layout(cols, flexibleHeight: 1);
            cols.GetComponent<HorizontalLayoutGroup>().childForceExpandHeight = true;

            var (playersScroll, playersContent) = ScrollList("Players", cols.transform);
            Layout(playersScroll, preferredWidth: 340, flexibleWidth: 0, flexibleHeight: 1);
            var playersText = Label("PlayersText", playersContent, "", 24, FontStyle.Normal, TextAnchor.UpperLeft);

            var (lbScroll, lbContent) = ScrollList("Leaderboard", cols.transform);
            Layout(lbScroll, flexibleWidth: 1, flexibleHeight: 1);
            var lbText = Label("LeaderboardText", lbContent, "", 26, FontStyle.Normal, TextAnchor.UpperLeft);

            var row = Group("Controls", card.transform, true, 16);
            var startBtn = Btn("StartRound", row.transform, "Start Round", 240);
            var tapBtn = Btn("TapGift", row.transform, "UNWRAP GIFT! (Tap)");
            tapBtn.GetComponent<Image>().color = new Color(0.14f, 0.48f, 0.74f, 0.95f);
            var backBtn = Btn("Back", row.transform, "Back to Lobby", 240);
            backBtn.GetComponent<Image>().color = new Color(0.18f, 0.28f, 0.38f, 0.92f);

            var status = Label("Status", card.transform, "", 22);
            status.color = MutedText;

            var screen = canvasGo.AddComponent<PartyScreen>();
            screen.headerText = header;
            screen.timerText = timer;
            screen.playersText = playersText;
            screen.leaderboardText = lbText;
            screen.statusText = status;
            screen.startRoundButton = startBtn;
            screen.tapGiftButton = tapBtn;
            screen.backToLobbyButton = backBtn;

            SaveScene(scene, ScenePath, 3);
        }
    }
}
