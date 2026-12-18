using SecretSanta.Features.Party;
using SecretSanta.Ui;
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

            // Fills the screen up to 1240x880; columns stack on narrow screens
            var card = CardPanel("PartyCard", canvasGo.transform, padding: 36, spacing: 18);
            var cardRect = (RectTransform)card.transform;
            Frame(canvasGo.transform, cardRect, 1240f, fillHeight: true, maxHeight: 880f);
            Entrance(card, UiEntrance.Mode.Self, 0.05f);

            var header = Title("Header", card.transform, "Live Party", 76);
            // the round state ("Get ready!", "TAP THE GIFT! 12.3s left") on a dark pill, wrapping if long
            var timerPlate = CardPanel("TimerPlate", card.transform, padding: 14, spacing: 0);
            timerPlate.GetComponent<GlassPanel>().fill = new Color(0.02f, 0.07f, 0.16f, 0.55f);
            timerPlate.GetComponent<GlassPanel>().radius = 26f;
            var timer = Label("Timer", timerPlate.transform, "Connecting…", 30);
            timer.font = DisplayFont;
            OnGlass(timer, new Color(0.75f, 0.96f, 1f));

            var cols = Row("Columns", card.transform, 820f, 20);
            Layout(cols, flexibleHeight: 1);
            cols.GetComponent<AdaptiveLayoutGroup>().childForceExpandHeight = true;

            var players = Group("PlayersColumn", cols.transform, false, 10);
            Layout(players, preferredWidth: 380, flexibleWidth: 0, flexibleHeight: 1);
            Heading("PlayersHeading", players.transform, "Players", 28);
            var (playersScroll, playersContent) = ScrollList("Players", players.transform);
            Layout(playersScroll, flexibleHeight: 1, minHeight: 170);
            var playersText = Label("PlayersText", playersContent, "", 24, FontStyle.Normal, TextAnchor.UpperLeft);

            var board = Group("LeaderboardColumn", cols.transform, false, 10);
            Layout(board, flexibleWidth: 1, flexibleHeight: 1);
            Heading("LeaderboardHeading", board.transform, "Leaderboard", 28);
            var (lbScroll, lbContent) = ScrollList("Leaderboard", board.transform);
            Layout(lbScroll, flexibleHeight: 1, minHeight: 200);
            var lbText = Label("LeaderboardText", lbContent, "", 26, FontStyle.Normal, TextAnchor.UpperLeft);

            var row = Row("Controls", card.transform, 760f, 14);
            var startBtn = Btn("StartRound", row.transform, "Start round", look: ButtonLook.Pine);
            var tapBtn = Btn("TapGift", row.transform, "Unwrap the gift!", look: ButtonLook.Berry);
            Layout(tapBtn.gameObject, preferredHeight: 96, flexibleWidth: 2);
            tapBtn.gameObject.AddComponent<Pulse>();
            var backBtn = Btn("Back", row.transform, "Back to lobby", look: ButtonLook.Glass);

            var status = Label("Status", card.transform, "", 22, FontStyle.Italic);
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
