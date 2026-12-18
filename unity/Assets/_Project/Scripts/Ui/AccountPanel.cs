using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// The Account panel, opened from your avatar in the top-left corner: who you're signed in as,
    /// your avatar (applies to all your groups), effect switches (falling snow, cursor snow trail),
    /// the cursor style, and Sign out. Built at runtime; settings live in <see cref="UserPrefs"/>.
    /// </summary>
    public sealed class AccountPanel : MonoBehaviour, IPointerClickHandler
    {
        static readonly (CursorStyle style, string label)[] CursorChoices =
        {
            (CursorStyle.Gift, "Gift box"), (CursorStyle.CandyCane, "Candy cane"),
            (CursorStyle.Snowflake, "Snowflake"), (CursorStyle.Normal, "Normal")
        };

        public Action<string> onPickAvatar;
        public Action onSignOut;

        RectTransform _card, _headerAvatarSlot;
        Text _emailText;
        PopIn _pop;
        PillSwitch _snowSwitch, _trailSwitch;
        readonly List<(string key, Button button, Image ring, RectTransform art)> _avatars =
            new List<(string, Button, Image, RectTransform)>();
        readonly List<(CursorStyle style, ButtonSkin skin)> _cursorButtons = new List<(CursorStyle, ButtonSkin)>();
        string _shownAvatar = "\u0000";

        public bool IsOpen => gameObject.activeSelf;

        public static AccountPanel Create(Transform canvas)
        {
            var overlay = new GameObject("AccountPanel", typeof(RectTransform), typeof(Image));
            overlay.transform.SetParent(canvas, false);
            var ort = (RectTransform)overlay.transform;
            ort.anchorMin = Vector2.zero;
            ort.anchorMax = Vector2.one;
            ort.offsetMin = ort.offsetMax = Vector2.zero;
            overlay.GetComponent<Image>().color = new Color(0.01f, 0.03f, 0.08f, 0.62f); // dims the lobby, catches clicks
            var panel = overlay.AddComponent<AccountPanel>();
            panel.Build();
            overlay.SetActive(false);
            return panel;
        }

        // ---------- open / close ----------

        public void Open(string email, string avatarKey, bool busy)
        {
            transform.SetAsLastSibling();
            Refresh(email, avatarKey, busy);
            _pop.enabled = true;
            gameObject.SetActive(true);
        }

        public void Close() => gameObject.SetActive(false);

        /// <summary>A click on the dimmed area outside the card closes the panel.</summary>
        public void OnPointerClick(PointerEventData e)
        {
            if (e.pointerCurrentRaycast.gameObject == gameObject) Close();
        }

        void Update()
        {
            if (Input.GetKeyDown(KeyCode.Escape)) Close();
        }

        public void Refresh(string email, string avatarKey, bool busy)
        {
            if (_emailText != null) _emailText.text = string.IsNullOrEmpty(email) ? "Signed in" : email;

            if (_shownAvatar != avatarKey)
            {
                _shownAvatar = avatarKey;
                foreach (Transform child in _headerAvatarSlot) Destroy(child.gameObject);
                var preset = AvatarCatalog.Find(avatarKey);
                var (big, _) = AvatarView.Create(_headerAvatarSlot, 92f, AvatarCatalog.LoadSprite(avatarKey),
                    preset?.Color ?? new Color(0.36f, 0.66f, 1f), preset?.Code ?? Initial(email));
                Centre((RectTransform)big.transform);
            }

            foreach (var (key, button, ring, art) in _avatars)
            {
                var chosen = key == avatarKey;
                ring.color = chosen ? AvatarView.SelectedRing : AvatarView.RingColour;
                var s = chosen ? 1.08f : 0.9f;
                art.localScale = new Vector3(s, s, 1f);
                button.interactable = !busy;
            }

            _snowSwitch.SetWithoutNotify(UserPrefs.FallingSnow);
            _trailSwitch.SetWithoutNotify(UserPrefs.CursorSnow);
            var current = UserPrefs.Cursor;
            foreach (var (style, skin) in _cursorButtons)
                skin.SetLook(style == current ? ButtonLook.Ice : ButtonLook.Glass);
        }

        // ---------- build ----------

        void Build()
        {
            var cardGo = new GameObject("Card", typeof(RectTransform), typeof(Image), typeof(VerticalLayoutGroup),
                typeof(ContentSizeFitter));
            cardGo.transform.SetParent(transform, false);
            _card = (RectTransform)cardGo.transform;
            _card.anchorMin = _card.anchorMax = _card.pivot = new Vector2(0.5f, 0.5f);
            _card.sizeDelta = new Vector2(760f, 0f);
            var glass = cardGo.AddComponent<GlassPanel>();
            glass.radius = 32f;
            glass.fill = new Color(0.04f, 0.1f, 0.22f, 0.94f);
            cardGo.GetComponent<Image>().color = glass.fill;
            var v = cardGo.GetComponent<VerticalLayoutGroup>();
            v.padding = new RectOffset(40, 40, 36, 36);
            v.spacing = 16f;
            v.childControlWidth = v.childControlHeight = true;
            v.childForceExpandWidth = true;
            v.childForceExpandHeight = false;
            cardGo.GetComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            _pop = cardGo.AddComponent<PopIn>();
            _pop.duration = 0.4f;
            AddSnowCap(_card);
            cardGo.AddComponent<PanelFit>(); // scales the card down on short screens

            // header: big avatar · who you are · close
            var header = HRow(_card, 22f, 100f);
            var slot = new GameObject("AvatarSlot", typeof(RectTransform), typeof(LayoutElement));
            slot.transform.SetParent(header, false);
            var sle = slot.GetComponent<LayoutElement>();
            sle.minWidth = sle.preferredWidth = 100f;
            sle.minHeight = sle.preferredHeight = 100f;
            _headerAvatarSlot = (RectTransform)slot.transform;

            var who = new GameObject("Who", typeof(RectTransform), typeof(VerticalLayoutGroup), typeof(LayoutElement));
            who.transform.SetParent(header, false);
            who.GetComponent<LayoutElement>().flexibleWidth = 1f;
            var wv = who.GetComponent<VerticalLayoutGroup>();
            wv.spacing = 2f;
            wv.childAlignment = TextAnchor.MiddleLeft;
            wv.childControlWidth = wv.childControlHeight = true;
            wv.childForceExpandWidth = true;
            wv.childForceExpandHeight = false;
            NewText(who.transform, "Your account", 36, UiFonts.Display, new Color(1f, 0.83f, 0.45f), TextAnchor.MiddleLeft);
            _emailText = NewText(who.transform, "", 22, UiFonts.Body, UiPalette.Frost, TextAnchor.MiddleLeft);

            var close = NewButton(header, "Close", ButtonLook.Glass, 140f, 58f);
            close.onClick.AddListener(Close);

            Divider();

            // avatar
            Section("Avatar", "Shown on every group you're in.");
            var gridGo = new GameObject("AvatarGrid", typeof(RectTransform), typeof(GridLayoutGroup));
            gridGo.transform.SetParent(_card, false);
            var grid = gridGo.GetComponent<GridLayoutGroup>();
            grid.cellSize = new Vector2(84f, 84f);
            grid.spacing = new Vector2(16f, 12f);
            grid.childAlignment = TextAnchor.MiddleLeft;
            grid.padding = new RectOffset(2, 2, 4, 4);
            foreach (var preset in AvatarCatalog.Presets)
            {
                var key = preset.Key;
                var cell = new GameObject("Pick " + preset.Label, typeof(RectTransform), typeof(Image), typeof(Button));
                cell.transform.SetParent(gridGo.transform, false);
                cell.GetComponent<Image>().color = new Color(1f, 1f, 1f, 0f);
                var button = cell.GetComponent<Button>();
                button.transition = Selectable.Transition.None;
                button.onClick.AddListener(() => onPickAvatar?.Invoke(key));
                cell.AddComponent<HoverCursor>();
                var (art, ring) = AvatarView.Create(cell.transform, 78f, AvatarCatalog.LoadSprite(key), preset.Color, preset.Code);
                var rt = (RectTransform)art.transform;
                Centre(rt);
                _avatars.Add((key, button, ring, rt));
            }

            Divider();

            // effects
            Section("Effects", null);
            _snowSwitch = SwitchRow("Falling snow", UserPrefs.FallingSnow, on => UserPrefs.FallingSnow = on);
            _trailSwitch = SwitchRow("Snow trail behind the cursor", UserPrefs.CursorSnow, on => UserPrefs.CursorSnow = on);

            Divider();

            // cursor
            Section("Cursor", null);
            var cursors = HRow(_card, 12f, 64f);
            foreach (var (style, label) in CursorChoices)
            {
                var b = NewButton(cursors, label, ButtonLook.Glass, -1f, 64f);
                b.GetComponent<LayoutElement>().flexibleWidth = 1f;
                var preview = GiftCursor.Preview(style);
                if (preview != null)
                {
                    var iconGo = new GameObject("Icon", typeof(RectTransform), typeof(RawImage));
                    iconGo.transform.SetParent(b.transform, false);
                    var icon = iconGo.GetComponent<RawImage>();
                    icon.texture = preview;
                    icon.raycastTarget = false;
                    var irt = icon.rectTransform;
                    irt.anchorMin = irt.anchorMax = new Vector2(0f, 0.5f);
                    irt.pivot = new Vector2(0f, 0.5f);
                    irt.sizeDelta = new Vector2(32f, 32f);
                    irt.anchoredPosition = new Vector2(14f, 0f);
                    var label2 = b.GetComponentInChildren<Text>();
                    label2.rectTransform.offsetMin = new Vector2(50f, label2.rectTransform.offsetMin.y);
                }
                var chosen = style;
                b.onClick.AddListener(() =>
                {
                    UserPrefs.Cursor = chosen;
                    foreach (var (s, skin) in _cursorButtons) skin.SetLook(s == chosen ? ButtonLook.Ice : ButtonLook.Glass);
                });
                _cursorButtons.Add((style, b.GetComponent<ButtonSkin>()));
            }

            Divider();

            // footer
            var footer = HRow(_card, 12f, 64f);
            var spacer = new GameObject("Spacer", typeof(RectTransform), typeof(LayoutElement));
            spacer.transform.SetParent(footer, false);
            spacer.GetComponent<LayoutElement>().flexibleWidth = 1f;
            var signOut = NewButton(footer, "Sign out", ButtonLook.Danger, 200f, 60f);
            signOut.onClick.AddListener(() => { Close(); onSignOut?.Invoke(); });
        }

        // ---------- helpers ----------

        void Section(string title, string hint)
        {
            NewText(_card, title, 26, UiFonts.Display, new Color(1f, 0.83f, 0.45f), TextAnchor.MiddleLeft);
            if (!string.IsNullOrEmpty(hint))
            {
                var t = NewText(_card, hint, 18, UiFonts.Italic, UiPalette.Frost, TextAnchor.MiddleLeft);
                t.color = new Color(UiPalette.Frost.r, UiPalette.Frost.g, UiPalette.Frost.b, 0.8f);
            }
        }

        PillSwitch SwitchRow(string label, bool on, Action<bool> changed)
        {
            var row = HRow(_card, 16f, 48f);
            var t = NewText(row, label, 24, UiFonts.Body, UiPalette.Snow, TextAnchor.MiddleLeft);
            t.gameObject.AddComponent<LayoutElement>().flexibleWidth = 1f;
            var sw = PillSwitch.Create(row, on);
            sw.onChanged = changed;
            return sw;
        }

        void Divider()
        {
            var go = new GameObject("Divider", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            go.transform.SetParent(_card, false);
            go.GetComponent<Image>().color = new Color(0.78f, 0.92f, 1f, 0.14f);
            go.GetComponent<Image>().raycastTarget = false;
            var le = go.GetComponent<LayoutElement>();
            le.minHeight = le.preferredHeight = 2f;
        }

        static Transform HRow(Transform parent, float spacing, float height)
        {
            var go = new GameObject("Row", typeof(RectTransform), typeof(HorizontalLayoutGroup), typeof(LayoutElement));
            go.transform.SetParent(parent, false);
            var h = go.GetComponent<HorizontalLayoutGroup>();
            h.spacing = spacing;
            h.childAlignment = TextAnchor.MiddleLeft;
            h.childControlWidth = h.childControlHeight = true;
            h.childForceExpandWidth = h.childForceExpandHeight = false;
            go.GetComponent<LayoutElement>().minHeight = height;
            return go.transform;
        }

        static Text NewText(Transform parent, string text, int size, Font font, Color colour, TextAnchor align)
        {
            var go = new GameObject("Text", typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.text = text;
            t.font = font;
            t.fontSize = size;
            t.color = colour;
            t.alignment = align;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            return t;
        }

        static Button NewButton(Transform parent, string label, ButtonLook look, float width, float height)
        {
            var go = DefaultControls.CreateButton(new DefaultControls.Resources());
            go.name = label;
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = Color.white;
            var text = go.GetComponentInChildren<Text>();
            text.text = label;
            text.fontSize = 24;
            go.AddComponent<ButtonSkin>().look = look;
            var le = go.AddComponent<LayoutElement>();
            le.minHeight = le.preferredHeight = height;
            if (width > 0f) le.minWidth = le.preferredWidth = width;
            return go.GetComponent<Button>();
        }

        static void AddSnowCap(Transform panel)
        {
            var cap = new GameObject("SnowCap", typeof(RectTransform), typeof(CanvasRenderer), typeof(LayoutElement));
            cap.transform.SetParent(panel, false);
            cap.GetComponent<LayoutElement>().ignoreLayout = true;
            var snow = cap.AddComponent<SnowCap>();
            var rt = (RectTransform)cap.transform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.pivot = new Vector2(0.5f, 0);
            rt.offsetMin = new Vector2(-10, 0);
            rt.offsetMax = new Vector2(10, 0);
            rt.sizeDelta = new Vector2(20, snow.tuck + snow.maxHeight + 4);
            rt.anchoredPosition = new Vector2(0, -snow.tuck);
        }

        static void Centre(RectTransform rt)
        {
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = Vector2.zero;
        }

        static string Initial(string email) =>
            string.IsNullOrEmpty(email) ? "?" : char.ToUpperInvariant(email[0]).ToString();
    }
}
