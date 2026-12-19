using System;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.SceneManagement;
using UnityEngine.UI;
using SecretSanta.Ui;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Shared helpers for the scene builders. The look: the winter workshop painting shown
    /// "cover"-style, an animated night sky, frosted glass cards with rounded corners, a modern
    /// rounded type family, and gradient pill buttons. Every layout is responsive:
    /// rows reflow into columns on narrow screens and cards scale to fit short ones.
    /// </summary>
    public static class UiBuilder
    {
        public const int FontSize = 28;
        public const float RowHeight = 76f;

        public static readonly Color Background = UiPalette.Night;
        public static readonly Color Card = UiPalette.GlassFill;
        public static readonly Color Gold = new Color(1f, 0.83f, 0.45f);
        public static readonly Color MutedText = UiPalette.Frost;
        public static readonly Color GlassText = UiPalette.Snow;

        const string FontFolder = "Assets/_Project/Resources/Fonts/";

        static Font LoadFont(string resourcePath)
        {
            var file = resourcePath.Substring("Fonts/".Length) + ".ttf";
            var f = AssetDatabase.LoadAssetAtPath<Font>(FontFolder + file);
            return f != null ? f : Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }

        public static Font BodyFont => LoadFont(UiFonts.BodyPath);
        public static Font BoldFont => LoadFont(UiFonts.BoldPath);
        public static Font ItalicFont => LoadFont(UiFonts.ItalicPath);
        public static Font DisplayFont => LoadFont(UiFonts.DisplayPath);
        public static Font TitleFont => LoadFont(UiFonts.TitlePath);

        static Font FontFor(FontStyle style) => style switch
        {
            FontStyle.Bold => BoldFont,
            FontStyle.BoldAndItalic => BoldFont,
            FontStyle.Italic => ItalicFont,
            _ => BodyFont
        };

        static DefaultControls.Resources Res => new DefaultControls.Resources
        {
            standard = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/UISprite.psd"),
            background = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/Background.psd"),
            inputField = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/InputFieldBackground.psd"),
            knob = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/Knob.psd"),
            checkmark = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/Checkmark.psd"),
            dropdown = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/DropdownArrow.psd"),
            mask = AssetDatabase.GetBuiltinExtraResource<Sprite>("UI/Skin/UIMask.psd")
        };

        // ---------- scene ----------

        /// <summary>A new scene: camera, EventSystem, responsive canvas, backdrop, sky, snow and music.</summary>
        public static (Scene scene, GameObject canvas) NewUiScene()
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            var cam = new GameObject("Main Camera", typeof(Camera), typeof(AudioListener)).GetComponent<Camera>();
            cam.tag = "MainCamera";
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = Background;

            var es = new GameObject("EventSystem", typeof(EventSystem));
            var inputSystemModule = Type.GetType("UnityEngine.InputSystem.UI.InputSystemUIInputModule, Unity.InputSystem");
            if (inputSystemModule != null) es.AddComponent(inputSystemModule);
            else es.AddComponent<StandaloneInputModule>();

            var canvas = new GameObject("Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            var canvasComponent = canvas.GetComponent<Canvas>();
            canvasComponent.renderMode = RenderMode.ScreenSpaceCamera;
            canvasComponent.worldCamera = cam;
            canvasComponent.planeDistance = 10f;
            var scaler = canvas.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.matchWidthOrHeight = 0.5f;
            canvas.AddComponent<ResponsiveCanvas>();

            AddBackdrop(canvas.transform);
            canvas.AddComponent<WinterSky>();
            canvas.AddComponent<SnowfallUi>();
            canvas.AddComponent<CursorSnowTrail>();
            canvas.AddComponent<ShootingStars>();
            canvas.AddComponent<GiftCursor>();
            canvas.AddComponent<GramophonePlayer>();
            return (scene, canvas);
        }

        static void AddBackdrop(Transform canvas)
        {
            const string path = "Assets/_Project/Art/Backgrounds/WinterWorkshop.png";
            var importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (importer != null && (importer.textureType != TextureImporterType.Sprite || importer.mipmapEnabled))
            {
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Single;
                importer.mipmapEnabled = false;
                importer.SaveAndReimport();
            }
            var sprite = AssetDatabase.LoadAssetAtPath<Sprite>(path);
            var go = new GameObject("WinterWorkshopBackdrop", typeof(RectTransform), typeof(Image));
            go.transform.SetParent(canvas, false);
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.color = Color.white;
            image.raycastTarget = false;
            Stretch(image.rectTransform);
            if (sprite != null) go.AddComponent<CoverImage>();
            else image.color = Background;
        }

        public static void SaveScene(Scene scene, string path, int buildIndex)
        {
            ProjectSetup.EnsureFolder(System.IO.Path.GetDirectoryName(path).Replace('\\', '/'));
            EditorSceneManager.SaveScene(scene, path);

            var scenes = EditorBuildSettings.scenes.Where(s => s.path != path).ToList();
            scenes.Insert(Mathf.Clamp(buildIndex, 0, scenes.Count), new EditorBuildSettingsScene(path, true));
            EditorBuildSettings.scenes = scenes.ToArray();
            Debug.Log($"[Setup] Built {path} (build index {buildIndex}).");
        }

        // ---------- responsive containers ----------

        /// <summary>
        /// A full-screen frame that keeps <paramref name="card"/> centred, at most
        /// <paramref name="maxWidth"/> wide, and scaled down when the screen is too short.
        /// </summary>
        public static ResponsiveFrame Frame(Transform canvas, RectTransform card, float maxWidth,
            float bottomReserve = 150f, float topReserve = 70f, bool fillHeight = false, float maxHeight = 900f)
        {
            var go = new GameObject(card.name + "Frame", typeof(RectTransform));
            go.transform.SetParent(canvas, false);
            Stretch((RectTransform)go.transform);
            card.SetParent(go.transform, false);
            var frame = go.AddComponent<ResponsiveFrame>();
            frame.card = card;
            frame.maxWidth = maxWidth;
            frame.margin = 32f;
            frame.bottomReserve = bottomReserve;
            frame.topReserve = topReserve;
            frame.fillHeight = fillHeight;
            frame.maxHeight = maxHeight;
            card.anchorMin = card.anchorMax = card.pivot = new Vector2(0.5f, 0.5f);
            card.sizeDelta = new Vector2(maxWidth, fillHeight ? maxHeight : card.sizeDelta.y);
            return frame;
        }

        /// <summary>A row that turns into a column when narrower than <paramref name="stackBelow"/>.</summary>
        public static GameObject Row(string name, Transform parent, float stackBelow = 600f, float spacing = 16f)
        {
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            var g = go.AddComponent<AdaptiveLayoutGroup>();
            g.stackBelowWidth = stackBelow;
            ConfigureLayout(g, spacing);
            g.childAlignment = TextAnchor.MiddleCenter;
            return go;
        }

        // ---------- layout ----------

        public static void ConfigureLayout(HorizontalOrVerticalLayoutGroup g, float spacing)
        {
            g.spacing = spacing;
            g.childAlignment = TextAnchor.UpperCenter;
            g.childControlWidth = true;
            g.childControlHeight = true;
            g.childForceExpandWidth = true;
            g.childForceExpandHeight = false;
        }

        public static GameObject Group(string name, Transform parent, bool horizontal, float spacing = 16)
        {
            if (horizontal) return Row(name, parent, 560f, spacing);
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            ConfigureLayout(go.AddComponent<VerticalLayoutGroup>(), spacing);
            return go;
        }

        /// <summary>A frosted glass panel with rounded corners, padding and a vertical layout.</summary>
        public static GameObject CardPanel(string name, Transform parent, int padding = 32, float spacing = 16)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = Card;
            go.AddComponent<GlassPanel>().radius = 30f;
            var layout = go.AddComponent<VerticalLayoutGroup>();
            layout.padding = new RectOffset(padding, padding, padding, padding);
            ConfigureLayout(layout, spacing);
            if (IsTopLevelCard(parent)) AddSnowCap(go.transform);
            return go;
        }

        /// <summary>Snow only settles on the outer cards; a panel inside a card stays clean.</summary>
        static bool IsTopLevelCard(Transform parent) =>
            parent.GetComponentInParent<GlassPanel>(true) == null &&
            parent.GetComponentInParent<IceGlassCard>(true) == null;



        /// <summary>A drift of snow (with icicles) sitting on the top edge of a panel.</summary>
        public static SnowCap AddSnowCap(Transform panel)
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
            return snow;
        }

        /// <summary>
        /// A clear, icy glass card (see <see cref="IceGlassCard"/>) with a drift of snow on its top edge.
        /// Use light text on it (<see cref="GlassText"/>).
        /// </summary>
        public static GameObject GlassCardPanel(string name, Transform parent, int padding = 32, float spacing = 16)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(CanvasGroup));
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = new Color(0.86f, 0.96f, 1f, 0.25f); // edit-mode preview; replaced at runtime
            var ice = go.AddComponent<IceGlassCard>();
            ice.backplateTint = new Color(0.01f, 0.04f, 0.12f, 0.62f);
            var layout = go.AddComponent<VerticalLayoutGroup>();
            layout.padding = new RectOffset(padding, padding, padding + 6, padding);
            ConfigureLayout(layout, spacing);

            AddSnowCap(go.transform);
            return go;
        }

        /// <summary>Light text with a soft drop shadow so it reads on glass.</summary>
        public static Text OnGlass(Text t, Color? color = null)
        {
            t.color = color ?? GlassText;
            if (t.GetComponent<Shadow>() == null)
            {
                var s = t.gameObject.AddComponent<Shadow>();
                s.effectColor = new Color(0.01f, 0.03f, 0.09f, 0.45f);
                s.effectDistance = new Vector2(0f, -2f);
            }
            return t;
        }

        /// <summary>Kept for the existing builders: fields are always glass-styled now.</summary>
        public static InputField OnGlass(InputField field) => field;

        public static LayoutElement Layout(GameObject go, float preferredWidth = -1, float preferredHeight = -1,
            float flexibleWidth = -1, float flexibleHeight = -1, float minHeight = -1)
        {
            // TryGetComponent, not ??: Unity's "fake null" in the editor breaks the ?? operator
            if (!go.TryGetComponent<LayoutElement>(out var le)) le = go.AddComponent<LayoutElement>();
            if (preferredWidth >= 0) le.preferredWidth = preferredWidth;
            if (preferredHeight >= 0) le.preferredHeight = preferredHeight;
            if (flexibleWidth >= 0) le.flexibleWidth = flexibleWidth;
            if (flexibleHeight >= 0) le.flexibleHeight = flexibleHeight;
            if (minHeight >= 0) le.minHeight = minHeight;
            return le;
        }

        public static void Stretch(RectTransform rt, float left = 0, float right = 0, float top = 0, float bottom = 0)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.offsetMin = new Vector2(left, bottom);
            rt.offsetMax = new Vector2(-right, -top);
        }

        // ---------- text ----------

        /// <summary>
        /// Body text in the rounded Nunito family. Wraps inside its width and grows in height, so a
        /// long line never runs into its neighbours.
        /// </summary>
        public static Text Label(string name, Transform parent, string text, int size = FontSize,
            FontStyle style = FontStyle.Normal, TextAnchor align = TextAnchor.MiddleCenter)
        {
            var go = DefaultControls.CreateText(Res);
            go.name = name;
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.text = text;
            t.font = FontFor(style);
            t.fontSize = size;
            t.fontStyle = FontStyle.Normal;
            t.alignment = align;
            t.lineSpacing = 1.08f;
            t.color = GlassText;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            go.AddComponent<LayoutElement>().minHeight = size + 14;
            return t;
        }

        /// <summary>A section heading in Fredoka.</summary>
        public static Text Heading(string name, Transform parent, string text, int size = 34,
            TextAnchor align = TextAnchor.MiddleLeft)
        {
            var t = Label(name, parent, text, size, FontStyle.Normal, align);
            t.font = DisplayFont;
            t.color = Gold;
            return OnGlass(t, Gold);
        }

        /// <summary>The big festive title (Mountains of Christmas) with a breathing gold glow.</summary>
        public static Text Title(string name, Transform parent, string text, int size = 84,
            TextAnchor align = TextAnchor.MiddleCenter)
        {
            var t = Label(name, parent, text, size, FontStyle.Normal, align);
            t.font = TitleFont;
            t.color = Color.white;
            t.resizeTextForBestFit = true;
            t.resizeTextMaxSize = size;
            t.resizeTextMinSize = Mathf.RoundToInt(size * 0.55f);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Truncate;
            t.GetComponent<LayoutElement>().minHeight = size * 1.15f;
            t.gameObject.AddComponent<TitleGlow>();
            return t;
        }

        /// <summary>A small rounded pill with text, for status and "Live" badges.</summary>
        public static Text Chip(string name, Transform parent, string text, int size = 22)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(HorizontalLayoutGroup));
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = new Color(0.02f, 0.08f, 0.18f, 0.55f);
            go.AddComponent<RoundedImage>().radius = 40f;
            var h = go.GetComponent<HorizontalLayoutGroup>();
            h.padding = new RectOffset(22, 22, 8, 8);
            h.childAlignment = TextAnchor.MiddleCenter;
            h.childControlWidth = h.childControlHeight = true;
            h.childForceExpandWidth = h.childForceExpandHeight = false;
            var t = Label(name + "Text", go.transform, text, size, FontStyle.Bold);
            return t;
        }

        // ---------- controls ----------

        public static InputField Input(string name, Transform parent, string placeholder,
            InputField.ContentType type = InputField.ContentType.Standard)
        {
            var go = DefaultControls.CreateInputField(Res);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = UiPalette.FieldFill;
            go.AddComponent<FieldSkin>();
            var field = go.GetComponent<InputField>();
            field.contentType = type;
            field.textComponent.font = BodyFont;
            field.textComponent.fontSize = FontSize;
            field.textComponent.color = Color.white;
            var ph = (Text)field.placeholder;
            ph.text = placeholder;
            ph.font = ItalicFont;
            ph.fontStyle = FontStyle.Normal;
            ph.fontSize = FontSize - 2;
            ph.color = new Color(MutedText.r, MutedText.g, MutedText.b, 0.55f);
            go.AddComponent<LayoutElement>().preferredHeight = RowHeight;
            return field;
        }

        /// <summary>A multi-line input whose text starts at the top left.</summary>
        public static InputField MultiLineInput(string name, Transform parent, string placeholder, float height)
        {
            var field = Input(name, parent, placeholder);
            field.lineType = InputField.LineType.MultiLineNewline;
            field.textComponent.alignment = TextAnchor.UpperLeft;
            ((Text)field.placeholder).alignment = TextAnchor.UpperLeft;
            var pad = field.textComponent.rectTransform;
            pad.offsetMin = new Vector2(pad.offsetMin.x, 14f);
            pad.offsetMax = new Vector2(pad.offsetMax.x, -14f);
            var ph = ((Text)field.placeholder).rectTransform;
            ph.offsetMin = new Vector2(ph.offsetMin.x, 14f);
            ph.offsetMax = new Vector2(ph.offsetMax.x, -14f);
            var le = field.GetComponent<LayoutElement>();
            le.preferredHeight = height;
            le.minHeight = Mathf.Min(height, 150f);
            le.flexibleHeight = 0.5f;
            return field;
        }

        public static Button Btn(string name, Transform parent, string label, float width = -1,
            ButtonLook look = ButtonLook.Pine)
        {
            var go = DefaultControls.CreateButton(Res);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = Color.white;
            go.AddComponent<ButtonSkin>().look = look;
            var t = go.GetComponentInChildren<Text>();
            t.text = label;
            t.font = DisplayFont;
            t.fontSize = FontSize;
            t.fontStyle = FontStyle.Normal;
            var le = go.AddComponent<LayoutElement>();
            le.preferredHeight = RowHeight;
            le.minHeight = 64f;
            le.minWidth = 120f;
            if (width > 0)
            {
                le.preferredWidth = width;
                le.flexibleWidth = 0;
            }
            return go.GetComponent<Button>();
        }

        /// <summary>
        /// A vertical scroll view. Returns its root (give it a LayoutElement) and the content
        /// transform, which has a vertical layout and grows with its children.
        /// </summary>
        public static (GameObject root, RectTransform content) ScrollList(string name, Transform parent, float spacing = 12)
        {
            var root = DefaultControls.CreateScrollView(Res);
            root.name = name;
            root.transform.SetParent(parent, false);
            root.GetComponent<Image>().color = new Color(0.01f, 0.04f, 0.1f, 0.35f);
            root.AddComponent<RoundedImage>().radius = 20f;

            // swap in NestedScrollRect: at its ends it hands the wheel/drag on to the page's scroll
            var plain = root.GetComponent<ScrollRect>();
            var viewportRef = plain.viewport;
            var contentRef = plain.content;
            var hBar = plain.horizontalScrollbar;
            var vBar = plain.verticalScrollbar;
            UnityEngine.Object.DestroyImmediate(plain);
            var scroll = root.AddComponent<NestedScrollRect>();
            scroll.viewport = viewportRef;
            scroll.content = contentRef;
            scroll.horizontalScrollbar = hBar;
            scroll.verticalScrollbar = vBar;
            scroll.horizontalScrollbarSpacing = -3;
            scroll.verticalScrollbarSpacing = -3;
            scroll.horizontal = false;
            scroll.movementType = ScrollRect.MovementType.Elastic;
            scroll.elasticity = 0.08f;
            scroll.inertia = true;
            scroll.decelerationRate = 0.12f;
            scroll.scrollSensitivity = 34;
            if (scroll.horizontalScrollbar != null)
            {
                UnityEngine.Object.DestroyImmediate(scroll.horizontalScrollbar.gameObject);
                scroll.horizontalScrollbar = null;
            }
            scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHideAndExpandViewport;
            if (scroll.verticalScrollbar != null)
            {
                var bar = scroll.verticalScrollbar;
                bar.GetComponent<Image>().color = new Color(1f, 1f, 1f, 0.04f);
                var brt = (RectTransform)bar.transform;
                brt.sizeDelta = new Vector2(10f, brt.sizeDelta.y);
                if (bar.handleRect != null)
                {
                    var handle = bar.handleRect.GetComponent<Image>();
                    handle.color = new Color(0.8f, 0.93f, 1f, 0.38f);
                    handle.gameObject.AddComponent<RoundedImage>().radius = 6f;
                }
            }
            // the viewport mask must not be the square default sprite with a visible edge
            var vp = scroll.viewport;
            if (vp != null)
            {
                var mask = vp.GetComponent<Mask>();
                if (mask != null) UnityEngine.Object.DestroyImmediate(mask);
                var vpImage = vp.GetComponent<Image>();
                if (vpImage != null) UnityEngine.Object.DestroyImmediate(vpImage);
                if (vp.GetComponent<RectMask2D>() == null) vp.gameObject.AddComponent<RectMask2D>();
            }

            var content = scroll.content;
            content.anchorMin = new Vector2(0, 1);
            content.anchorMax = new Vector2(1, 1);
            content.pivot = new Vector2(0.5f, 1);
            content.sizeDelta = Vector2.zero;
            var layout = content.gameObject.AddComponent<VerticalLayoutGroup>();
            layout.padding = new RectOffset(16, 16, 14, 14);
            ConfigureLayout(layout, spacing);
            content.gameObject.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            root.AddComponent<ScrollHints>(); // visible thumb + edge shadows, so you can tell it scrolls
            return (root, content);
        }

        /// <summary>Adds the "fade children in one by one" entrance to a panel.</summary>
        public static UiEntrance Entrance(GameObject go, UiEntrance.Mode mode = UiEntrance.Mode.Stagger, float delay = 0.05f)
        {
            var e = go.AddComponent<UiEntrance>();
            e.mode = mode;
            e.delay = delay;
            return e;
        }
    }
}
