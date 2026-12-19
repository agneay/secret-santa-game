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
    /// Layout: floating glass top bar · a scrollable body with the groups card and the selected
    /// group side by side on wide screens, stacked on phones · a status pill at the bottom.
    /// </summary>
    public static class LobbySceneBuilder
    {
        public const string ScenePath = "Assets/_Project/Scenes/Lobby.unity";

        const float TopBarHeight = 104f;
        const float BottomStrip = 92f;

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
            var sky = canvasGo.GetComponent<WinterSky>();
            if (sky != null) sky.garland = false; // the top bar sits where the lights would hang
            var screen = canvasGo.AddComponent<LobbyScreen>();

            var topBar = BuildTopBar(screen, canvas);

            // ---------- body: scrolls when the cards don't fit ----------
            var body = new GameObject("Body", typeof(RectTransform), typeof(Image), typeof(ScrollRect));
            body.transform.SetParent(canvas, false);
            Stretch((RectTransform)body.transform, top: TopBarHeight + 24f, bottom: BottomStrip);
            body.GetComponent<Image>().color = new Color(0, 0, 0, 0); // catches drags on empty space

            var viewport = new GameObject("Viewport", typeof(RectTransform), typeof(RectMask2D));
            viewport.transform.SetParent(body.transform, false);
            Stretch((RectTransform)viewport.transform);

            var content = new GameObject("Content", typeof(RectTransform));
            content.transform.SetParent(viewport.transform, false);
            var contentRect = (RectTransform)content.transform;
            contentRect.anchorMin = new Vector2(0, 1);
            contentRect.anchorMax = new Vector2(1, 1);
            contentRect.pivot = new Vector2(0.5f, 1);
            contentRect.sizeDelta = new Vector2(0, 900);
            var columns = content.AddComponent<AdaptiveLayoutGroup>();
            columns.stackBelowWidth = 1450f;
            ConfigureLayout(columns, 24);
            columns.padding = new RectOffset(24, 24, 44, 24); // room for the snow drifts on the cards
            columns.childForceExpandWidth = false;
            columns.childForceExpandHeight = true;
            content.AddComponent<FillViewport>().viewport = (RectTransform)viewport.transform;

            var scroll = body.GetComponent<ScrollRect>();
            scroll.viewport = (RectTransform)viewport.transform;
            scroll.content = contentRect;
            scroll.horizontal = false;
            scroll.movementType = ScrollRect.MovementType.Elastic;
            scroll.elasticity = 0.08f;
            scroll.scrollSensitivity = 40f;
            body.AddComponent<ScrollHints>().chevron = true; // thumb, edge shadows and a "more below" chevron

            BuildGroupsCard(screen, content.transform);
            BuildDetailCard(screen, content.transform);

            // ---------- status pill, right of the music player ----------
            var statusPanel = new GameObject("StatusPanel", typeof(RectTransform), typeof(Image));
            statusPanel.transform.SetParent(canvas, false);
            statusPanel.GetComponent<Image>().color = new Color(0.02f, 0.07f, 0.16f, 0.6f);
            statusPanel.AddComponent<GlassPanel>().radius = 30f;
            var statusRect = (RectTransform)statusPanel.transform;
            statusRect.anchorMin = new Vector2(0, 0);
            statusRect.anchorMax = new Vector2(1, 0);
            statusRect.pivot = new Vector2(0.5f, 0);
            statusRect.offsetMin = new Vector2(420, 14);
            statusRect.offsetMax = new Vector2(-24, 76);

            var status = Label("Status", statusPanel.transform, "", 22, FontStyle.Italic);
            Stretch(status.rectTransform, 24, 24, 4, 4);
            status.color = MutedText;
            status.resizeTextForBestFit = true;
            status.resizeTextMaxSize = 22;
            status.resizeTextMinSize = 14;
            status.verticalOverflow = VerticalWrapMode.Truncate;
            screen.statusText = status;

            topBar.transform.SetAsLastSibling(); // its fairy lights hang over the cards

            SaveScene(scene, ScenePath, 1);
        }

        static GameObject BuildTopBar(LobbyScreen screen, Transform canvas)
        {
            var top = new GameObject("TopBar", typeof(RectTransform), typeof(Image), typeof(HorizontalLayoutGroup));
            top.transform.SetParent(canvas, false);
            top.GetComponent<Image>().color = new Color(0.03f, 0.08f, 0.18f, 0.66f);
            top.AddComponent<GlassPanel>().radius = 34f;
            var topRect = (RectTransform)top.transform;
            topRect.anchorMin = new Vector2(0, 1);
            topRect.anchorMax = new Vector2(1, 1);
            topRect.pivot = new Vector2(0.5f, 1);
            topRect.offsetMin = new Vector2(24, -(TopBarHeight + 18));
            topRect.offsetMax = new Vector2(-24, -18);
            var layout = top.GetComponent<HorizontalLayoutGroup>();
            layout.padding = new RectOffset(30, 18, 10, 10);
            layout.spacing = 18;
            layout.childAlignment = TextAnchor.MiddleLeft;
            layout.childControlWidth = layout.childControlHeight = true;
            layout.childForceExpandWidth = false;
            layout.childForceExpandHeight = false;
            Entrance(top, UiEntrance.Mode.Self, 0f);

            // your avatar, top-left: opens the Account panel (avatar, effects, cursor, sign out)
            var account = new GameObject("AccountButton", typeof(RectTransform), typeof(Image), typeof(Button), typeof(LayoutElement));
            account.transform.SetParent(top.transform, false);
            account.GetComponent<Image>().color = new Color(1f, 1f, 1f, 0f);
            var accountButton = account.GetComponent<Button>();
            accountButton.transition = Selectable.Transition.None;
            var ale = account.GetComponent<LayoutElement>();
            ale.minWidth = ale.preferredWidth = 68f;
            ale.minHeight = ale.preferredHeight = 68f;
            ale.flexibleWidth = 0f;
            screen.accountButton = accountButton;

            var title = Title("Title", top.transform, "Secret Santa", 60, TextAnchor.MiddleLeft);
            Layout(title.gameObject, preferredWidth: 360, flexibleWidth: 0);

            screen.userText = Label("User", top.transform, "", 22, FontStyle.Normal, TextAnchor.MiddleLeft);
            screen.userText.color = MutedText;
            screen.userText.resizeTextForBestFit = true;
            screen.userText.resizeTextMaxSize = 22;
            screen.userText.resizeTextMinSize = 14;
            Layout(screen.userText.gameObject, flexibleWidth: 1);
            screen.userText.gameObject.AddComponent<ShowAboveWidth>().minParentWidth = 1180f;

            screen.modeText = Label("Mode", top.transform, "", 18, FontStyle.Italic, TextAnchor.MiddleRight);
            screen.modeText.color = new Color(MutedText.r, MutedText.g, MutedText.b, 0.75f);
            Layout(screen.modeText.gameObject, preferredWidth: 300, flexibleWidth: 0);
            screen.modeText.gameObject.AddComponent<ShowAboveWidth>().minParentWidth = 1600f;

            // spacer keeps the chip and button on the right when the user text is hidden
            var spacer = new GameObject("Spacer", typeof(RectTransform), typeof(LayoutElement));
            spacer.transform.SetParent(top.transform, false);
            spacer.GetComponent<LayoutElement>().flexibleWidth = 0.001f;

            screen.liveText = Chip("Live", top.transform, "", 22);
            // Sign out now lives in the Account panel (click your avatar)

            top.AddComponent<FairyLights>();
            return top;
        }

        static void BuildGroupsCard(LobbyScreen screen, Transform parent)
        {
            var card = CardPanel("GroupsCard", parent, padding: 28, spacing: 14);
            // a hair of flexible width: next to the group card it stays 620 wide, stacked on a phone it fills the row
            Layout(card, preferredWidth: 620, flexibleWidth: 0.001f, flexibleHeight: 1);
            Entrance(card, UiEntrance.Mode.Self, 0.08f);

            var header = Row("Header", card.transform, 420f, 12);
            header.GetComponent<AdaptiveLayoutGroup>().childForceExpandWidth = false;
            var h = Heading("Heading", header.transform, "Your groups", 36);
            Layout(h.gameObject, flexibleWidth: 1);
            screen.refreshButton = Btn("Refresh", header.transform, "Refresh", 170, ButtonLook.Glass);
            Layout(screen.refreshButton.gameObject, preferredHeight: 60);

            screen.groupSearchInput = Input("GroupSearch", card.transform, "Search groups or members…");
            Layout(screen.groupSearchInput.gameObject, preferredHeight: 60);

            var (list, content) = ScrollList("GroupList", card.transform);
            // sized for a few groups (it scrolls for more), so Create and Join stay in view
            Layout(list, preferredHeight: 250, flexibleHeight: 0, minHeight: 150);
            screen.groupListContent = content;
            screen.noGroupsText = Label("NoGroups", content, "No groups yet. Create one, or join with an ID.", 22,
                FontStyle.Italic);
            screen.noGroupsText.color = MutedText;
            var template = Btn("GroupButtonTemplate", content, "Group", look: ButtonLook.Glass);
            var skin = template.GetComponent<ButtonSkin>();
            skin.textAlign = TextAnchor.MiddleLeft;
            skin.shine = false;
            skin.radius = 18f;
            template.GetComponentInChildren<Text>().alignment = TextAnchor.MiddleLeft;
            Layout(template.gameObject, preferredHeight: 86);
            screen.groupButtonTemplate = template;

            Heading("CreateHeading", card.transform, "Create a group", 28);
            screen.createNameInput = Input("GroupName", card.transform, "Group name, e.g. Family 2026");
            var row = Row("BudgetRow", card.transform, 520f, 12);
            screen.createBudgetInput = Input("Budget", row.transform, "Budget", InputField.ContentType.IntegerNumber);
            Layout(screen.createBudgetInput.gameObject, flexibleWidth: 1.5f);
            screen.createCurrencyInput = Input("Currency", row.transform, "INR");
            screen.createCurrencyInput.characterLimit = 3;
            screen.createCurrencyInput.text = "INR";
            Layout(screen.createCurrencyInput.gameObject, preferredWidth: 96, flexibleWidth: 0);
            screen.createButton = Btn("Create", row.transform, "Create", 156, ButtonLook.Gold);

            Heading("JoinHeading", card.transform, "Join a group", 28);
            var joinRow = Row("JoinRow", card.transform, 460f, 12);
            screen.joinIdInput = Input("GroupId", joinRow.transform, "Invite ID");
            screen.joinButton = Btn("Join", joinRow.transform, "Join", 170, ButtonLook.Ice);
        }

        static void BuildDetailCard(LobbyScreen screen, Transform parent)
        {
            var card = CardPanel("GroupCard", parent, padding: 30, spacing: 16);
            Layout(card, flexibleWidth: 1, flexibleHeight: 1);
            Entrance(card, UiEntrance.Mode.Self, 0.16f);

            // Shown when there's no group selected
            var empty = Group("EmptyPanel", card.transform, false, 18);
            Layout(empty, flexibleHeight: 1, minHeight: 260);
            empty.GetComponent<VerticalLayoutGroup>().childAlignment = TextAnchor.MiddleCenter;
            var flake = new GameObject("Snowflake", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            flake.transform.SetParent(empty.transform, false);
            flake.GetComponent<LayoutElement>().preferredHeight = 120;
            flake.GetComponent<Image>().color = new Color(0.8f, 0.94f, 1f, 0.5f);
            flake.GetComponent<Image>().preserveAspect = true;
            flake.AddComponent<SnowflakeIcon>();
            var hint = Label("Hint", empty.transform,
                "Your Secret Santa circle starts here.\nCreate a group, or enter the invite ID a friend shared.",
                28, FontStyle.Italic);
            hint.color = MutedText;
            screen.emptyPanel = empty;
            Entrance(empty);

            // The selected group
            var detail = Group("DetailPanel", card.transform, false, 16);
            Layout(detail, flexibleHeight: 1);
            screen.detailPanel = detail;
            Entrance(detail, UiEntrance.Mode.Stagger, 0f);

            screen.groupNameText = Label("GroupName", detail.transform, "", 46, FontStyle.Normal, TextAnchor.MiddleLeft);
            screen.groupNameText.font = DisplayFont;
            OnGlass(screen.groupNameText, Gold);

            var idRow = Row("IdRow", detail.transform, 640f, 12);
            var idLabel = Label("IdLabel", idRow.transform, "Invite ID", 24, FontStyle.Bold, TextAnchor.MiddleLeft);
            idLabel.color = MutedText;
            Layout(idLabel.gameObject, preferredWidth: 140, flexibleWidth: 0);
            screen.groupIdField = Input("GroupIdField", idRow.transform, "");
            screen.groupIdField.readOnly = true;
            screen.copyIdButton = Btn("CopyId", idRow.transform, "Copy", 150, ButtonLook.Ice);

            screen.groupInfoText = Label("Info", detail.transform, "", 24, FontStyle.Normal, TextAnchor.MiddleLeft);

            var drawRow = Row("DrawRow", detail.transform, 980f, 12);
            screen.drawStatusText = Label("DrawStatus", drawRow.transform, "", 22, FontStyle.Italic, TextAnchor.MiddleLeft);
            screen.drawStatusText.color = MutedText;
            Layout(screen.drawStatusText.gameObject, flexibleWidth: 1.4f);
            screen.runDrawButton = Btn("RunDraw", drawRow.transform, "Run draw", look: ButtonLook.Gold);
            screen.revealInOneMinButton = Btn("RevealIn1Min", drawRow.transform, "Reveal in 1m", look: ButtonLook.Gold);
            screen.openRevealButton = Btn("OpenReveal", drawRow.transform, "Open reveal", look: ButtonLook.Berry);
            screen.openRevealButton.gameObject.AddComponent<Pulse>();
            screen.dropOutButton = Btn("DropOut", drawRow.transform, "Drop out", look: ButtonLook.Danger);

            var columns = Row("Columns", detail.transform, 980f, 22);
            Layout(columns, flexibleHeight: 1);
            columns.GetComponent<AdaptiveLayoutGroup>().childForceExpandHeight = true;

            // Members (live)
            var members = Group("MembersColumn", columns.transform, false, 10);
            // explicit widths: otherwise the long notices in the wishlist column claim nearly all the room
            Layout(members, preferredWidth: 320, flexibleWidth: 1, flexibleHeight: 1);
            members.GetComponent<LayoutElement>().minWidth = 260;
            Heading("MembersHeading", members.transform, "Members", 28);

            var (membersScroll, membersContent) = ScrollList("Members", members.transform);
            Layout(membersScroll, flexibleHeight: 1, minHeight: 200);
            screen.membersText = Label("MembersText", membersContent, "", 20, FontStyle.Italic, TextAnchor.MiddleLeft);
            screen.membersText.color = MutedText;

            // Wishlist and gift ideas
            var wish = Group("Wishlist", columns.transform, false, 12);
            Layout(wish, preferredWidth: 420, flexibleWidth: 1.3f, flexibleHeight: 1);
            wish.GetComponent<LayoutElement>().minWidth = 300;
            Heading("WishlistHeading", wish.transform, "Your wishlist", 28);
            var privacy = Label("WishlistPrivacy", wish.transform, "Only you can see it.", 18, FontStyle.Italic,
                TextAnchor.MiddleLeft);
            privacy.color = MutedText;
            privacy.GetComponent<LayoutElement>().minHeight = 24;
            screen.wishlistInput = MultiLineInput("WishlistInput", wish.transform,
                "One wish per line, e.g.\nbooks\nfilter coffee\nwarm socks", 220);
            var wishlistNotice = Label("WishlistAiNotice", wish.transform,
                "Gift ideas come from an AI (Google Gemini for now), so your wishes are sent to it. Leave out personal details like your address or phone number.",
                17, FontStyle.Italic, TextAnchor.MiddleLeft);
            wishlistNotice.color = MutedText;
            wishlistNotice.GetComponent<LayoutElement>().minHeight = 24;

            var buttons = Row("Buttons", wish.transform, 520f, 12);
            screen.saveWishlistButton = Btn("Save", buttons.transform, "Save wishlist", look: ButtonLook.Pine);
            screen.giftIdeasButton = Btn("GiftIdeas", buttons.transform, "Get gift ideas", look: ButtonLook.Gold);

            var ideasNotice = Label("GiftIdeasAiNotice", wish.transform,
                "Ideas are suggestions from an AI, based on the wishlist and your group's budget. Use your own judgement!",
                17, FontStyle.Italic, TextAnchor.MiddleLeft);
            ideasNotice.color = MutedText;
            ideasNotice.GetComponent<LayoutElement>().minHeight = 24;

            var (ideasScroll, ideasContent) = ScrollList("Ideas", wish.transform);
            Layout(ideasScroll, flexibleHeight: 1, minHeight: 140);
            screen.giftIdeasText = Label("IdeasText", ideasContent, "", 24, FontStyle.Normal, TextAnchor.UpperLeft);

            detail.SetActive(false);
        }
    }
}
