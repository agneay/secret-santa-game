using SecretSanta.Features.Lobby;
using SecretSanta.Ui;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UI;
using static SecretSanta.EditorTools.UiBuilder;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Builds Assets/_Project/Scenes/Lobby.unity from code. Menu: Secret Santa > Rebuild Lobby Scene.
    /// Layout: top bar · groups card on the left · selected group on the right · status line at the bottom.
    /// </summary>
    public static class LobbySceneBuilder
    {
        public const string ScenePath = "Assets/_Project/Scenes/Lobby.unity";

        [MenuItem("Secret Santa/Rebuild Lobby Scene")]
        public static void BuildFromMenu()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Build();
        }

        [MenuItem("Secret Santa/Rebuild All Scenes")]
        public static void BuildAllFromMenu()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            BuildAll();
        }

        /// <summary>Also the entry point for batch mode: -executeMethod SecretSanta.EditorTools.LobbySceneBuilder.BuildAll</summary>
        public static void BuildAll()
        {
            SignInSceneBuilder.Build();
            Build();
            RevealSceneBuilder.Build();
            PartySceneBuilder.Build();
            EditorSceneManager.OpenScene(SignInSceneBuilder.ScenePath);
        }

        public static void Build()
        {
            var (scene, canvasGo) = NewUiScene();
            var canvas = canvasGo.transform;
            var backdrop = canvas.Find("WinterWorkshopBackdrop");
            if (backdrop != null) backdrop.GetComponent<Image>().color = new Color(0.42f, 0.52f, 0.66f, 1f);
            var screen = canvasGo.AddComponent<LobbyScreen>();

            // ---------- top bar ----------
            var top = Group("TopBar", canvas, true, 24);
            top.AddComponent<UnityEngine.UI.Image>().color = new Color(0.02f, 0.12f, 0.16f, 0.96f);
            var topRect = (RectTransform)top.transform;
            topRect.anchorMin = new Vector2(0, 1);
            topRect.anchorMax = new Vector2(1, 1);
            topRect.pivot = new Vector2(0.5f, 1);
            topRect.sizeDelta = new Vector2(0, 110);
            topRect.anchoredPosition = Vector2.zero;
            var topLayout = top.GetComponent<HorizontalLayoutGroup>();
            topLayout.padding = new RectOffset(32, 32, 18, 18);
            topLayout.childAlignment = TextAnchor.MiddleLeft;

            var title = Label("Title", top.transform, "Secret Santa", 48, FontStyle.Bold, TextAnchor.MiddleLeft);
            title.color = Gold;
            Layout(title.gameObject, preferredWidth: 360, flexibleWidth: 0);
            screen.userText = Label("User", top.transform, "", 26, FontStyle.Normal, TextAnchor.MiddleLeft);
            screen.userText.color = MutedText;
            screen.modeText = Label("Mode", top.transform, "", 22, FontStyle.Italic, TextAnchor.MiddleRight);
            screen.modeText.color = MutedText;
            screen.liveText = Label("Live", top.transform, "", 26, FontStyle.Bold, TextAnchor.MiddleRight);
            Layout(screen.liveText.gameObject, preferredWidth: 240, flexibleWidth: 0);
            screen.signOutButton = Btn("SignOut", top.transform, "Sign out", 200);

            // ---------- body ----------
            var body = Group("Body", canvas, true, 24);
            Stretch((RectTransform)body.transform, top: 110, bottom: 80);
            var bodyLayout = body.GetComponent<HorizontalLayoutGroup>();
            bodyLayout.padding = new RectOffset(24, 24, 8, 8);
            bodyLayout.childForceExpandHeight = true;
            bodyLayout.childForceExpandWidth = false;

            BuildGroupsCard(screen, body.transform);
            BuildDetailCard(screen, body.transform);

            // ---------- status line ----------
            var statusPanel = new GameObject("StatusPanel", typeof(RectTransform), typeof(UnityEngine.UI.Image));
            statusPanel.transform.SetParent(canvas, false);
            var statusPanelRect = (RectTransform)statusPanel.transform;
            statusPanelRect.anchorMin = new Vector2(0, 0);
            statusPanelRect.anchorMax = new Vector2(1, 0);
            statusPanelRect.pivot = new Vector2(0.5f, 0);
            statusPanelRect.offsetMin = new Vector2(392, 8);
            statusPanelRect.offsetMax = new Vector2(-24, 72);
            statusPanel.GetComponent<UnityEngine.UI.Image>().color = new Color(0.02f, 0.12f, 0.16f, 0.94f);

            var status = Label("Status", statusPanel.transform, "", 24);
            Stretch(status.rectTransform, 18, 18, 4, 4);
            status.color = MutedText;
            var statusRect = (RectTransform)status.transform;
            screen.statusText = status;

            SaveScene(scene, ScenePath, 1);
        }

        static void BuildGroupsCard(LobbyScreen screen, Transform parent)
        {
            var card = CardPanel("GroupsCard", parent, padding: 28, spacing: 14);
            Layout(card, preferredWidth: 680, flexibleWidth: 0, flexibleHeight: 1);

            var header = Group("Header", card.transform, true);
            var h = Label("Heading", header.transform, "Your groups", 34, FontStyle.Bold, TextAnchor.MiddleLeft);
            h.color = Gold;
            screen.refreshButton = Btn("Refresh", header.transform, "Refresh", 180);

            var (list, content) = ScrollList("GroupList", card.transform);
            Layout(list, flexibleHeight: 1, minHeight: 200);
            screen.groupListContent = content;
            screen.noGroupsText = Label("NoGroups", content, "No groups yet. Create one, or join with an ID.", 24,
                FontStyle.Italic);
            screen.noGroupsText.color = MutedText;
            var template = Btn("GroupButtonTemplate", content, "Group");
            template.GetComponentInChildren<Text>().alignment = TextAnchor.MiddleLeft;
            template.GetComponentInChildren<Text>().rectTransform.offsetMin = new Vector2(20, 0);
            Layout(template.gameObject, preferredHeight: 64);
            screen.groupButtonTemplate = template;

            Label("CreateHeading", card.transform, "Create a group", 28, FontStyle.Bold, TextAnchor.MiddleLeft);
            screen.createNameInput = Input("GroupName", card.transform, "Group name, e.g. Family 2026");
            var row = Group("BudgetRow", card.transform, true);
            screen.createBudgetInput = Input("Budget", row.transform, "Budget, e.g. 1000", InputField.ContentType.IntegerNumber);
            screen.createCurrencyInput = Input("Currency", row.transform, "INR");
            screen.createCurrencyInput.characterLimit = 3;
            screen.createCurrencyInput.text = "INR";
            Layout(screen.createCurrencyInput.gameObject, preferredWidth: 140, flexibleWidth: 0);
            screen.createButton = Btn("Create", row.transform, "Create", 180);

            Label("JoinHeading", card.transform, "Join a group", 28, FontStyle.Bold, TextAnchor.MiddleLeft);
            var joinRow = Group("JoinRow", card.transform, true);
            screen.joinIdInput = Input("GroupId", joinRow.transform, "Group ID from a friend");
            screen.joinButton = Btn("Join", joinRow.transform, "Join", 180);
        }

        static void BuildDetailCard(LobbyScreen screen, Transform parent)
        {
            var card = CardPanel("GroupCard", parent, padding: 28, spacing: 14);
            Layout(card, flexibleWidth: 1, flexibleHeight: 1);

            // Shown when there's no group selected
            var empty = Group("EmptyPanel", card.transform, false);
            Layout(empty, flexibleHeight: 1);
            var hint = Label("Hint", empty.transform,
                "Your Secret Santa circle starts here.\nCreate a group, or enter the invite ID a friend shared.",
                30, FontStyle.Italic);
            hint.color = MutedText;
            Layout(hint.gameObject, flexibleHeight: 1);
            screen.emptyPanel = empty;

            // The selected group
            var detail = Group("DetailPanel", card.transform, false, 14);
            Layout(detail, flexibleHeight: 1);
            screen.detailPanel = detail;

            screen.groupNameText = Label("GroupName", detail.transform, "", 42, FontStyle.Bold, TextAnchor.MiddleLeft);
            screen.groupNameText.color = Gold;

            var idRow = Group("IdRow", detail.transform, true);
            var idLabel = Label("IdLabel", idRow.transform, "Group ID", 26, FontStyle.Normal, TextAnchor.MiddleLeft);
            Layout(idLabel.gameObject, preferredWidth: 150, flexibleWidth: 0);
            screen.groupIdField = Input("GroupIdField", idRow.transform, "");
            screen.groupIdField.readOnly = true;
            screen.copyIdButton = Btn("CopyId", idRow.transform, "Copy", 160);

            screen.groupInfoText = Label("Info", detail.transform, "", 26, FontStyle.Normal, TextAnchor.MiddleLeft);

            var drawRow = Group("DrawRow", detail.transform, true, 12);
            screen.drawStatusText = Label("DrawStatus", drawRow.transform, "", 22, FontStyle.Italic, TextAnchor.MiddleLeft);
            screen.drawStatusText.color = MutedText;
            screen.runDrawButton = Btn("RunDraw", drawRow.transform, "Run draw", 180);
            screen.openRevealButton = Btn("OpenReveal", drawRow.transform, "Open reveal", 200);
            screen.openRevealButton.GetComponent<Image>().color = new Color(0.14f, 0.48f, 0.74f, 0.95f);
            screen.dropOutButton = Btn("DropOut", drawRow.transform, "Drop out", 160);
            screen.dropOutButton.GetComponent<Image>().color = new Color(0.55f, 0.2f, 0.24f, 0.92f);

            var columns = Group("Columns", detail.transform, true, 24);
            Layout(columns, flexibleHeight: 1);
            columns.GetComponent<HorizontalLayoutGroup>().childForceExpandHeight = true;

            // Members (live)
            var (membersScroll, membersContent) = ScrollList("Members", columns.transform);
            Layout(membersScroll, flexibleWidth: 1, flexibleHeight: 1);
            screen.membersText = Label("MembersText", membersContent, "", 28, FontStyle.Normal, TextAnchor.UpperLeft);

            // Wishlist and gift ideas
            var wish = Group("Wishlist", columns.transform, false, 12);
            Layout(wish, flexibleWidth: 1.3f, flexibleHeight: 1);
            Label("WishlistHeading", wish.transform, "Your wishlist (only you can see it)", 28, FontStyle.Bold,
                TextAnchor.MiddleLeft);
            screen.wishlistInput = MultiLineInput("WishlistInput", wish.transform,
                "One wish per line, e.g.\nbooks\nfilter coffee\nwarm socks", 230);
            var wishlistNotice = Label("WishlistAiNotice", wish.transform,
                "Your wishlist is shared with Google's AI to suggest gift ideas. Don't include personal details.",
                16, FontStyle.Italic, TextAnchor.MiddleLeft);
            wishlistNotice.color = MutedText;
            wishlistNotice.GetComponent<LayoutElement>().minHeight = 24;

            var buttons = Group("Buttons", wish.transform, true);
            screen.saveWishlistButton = Btn("Save", buttons.transform, "Save wishlist");
            screen.giftIdeasButton = Btn("GiftIdeas", buttons.transform, "Get gift ideas");

            var ideasNotice = Label("GiftIdeasAiNotice", wish.transform,
                "Gift ideas are generated by Google's AI from your giftee's wishlist and budget.",
                16, FontStyle.Italic, TextAnchor.MiddleLeft);
            ideasNotice.color = MutedText;
            ideasNotice.GetComponent<LayoutElement>().minHeight = 24;

            var (ideasScroll, ideasContent) = ScrollList("Ideas", wish.transform);
            Layout(ideasScroll, flexibleHeight: 1, minHeight: 120);
            screen.giftIdeasText = Label("IdeasText", ideasContent, "", 24, FontStyle.Normal, TextAnchor.UpperLeft);

            detail.SetActive(false);
        }
    }
}
