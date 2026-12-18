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
    /// Shared helpers for the scene builders. The look is intentionally restrained:
    /// a deep winter-night backdrop, evergreen cards and warm gold accents.
    /// </summary>
    public static class UiBuilder
    {
        public const int FontSize = 28;
        public const float RowHeight = 72f;

        public static readonly Color Background = new Color(0.025f, 0.07f, 0.13f);
        public static readonly Color Card = new Color(0.03f, 0.12f, 0.18f, 0.86f);
        public static readonly Color CardEdge = new Color(0.62f, 0.88f, 0.98f, 0.55f);
        public static readonly Color Gold = new Color(1f, 0.79f, 0.32f);
        public static readonly Color MutedText = new Color(0.69f, 0.82f, 0.83f);
        public static readonly Color InputFill = new Color(0.015f, 0.09f, 0.12f, 0.92f);
        public static readonly Color ButtonFill = new Color(0.12f, 0.55f, 0.45f);
        public static readonly Color ButtonText = new Color(0.98f, 1f, 0.97f);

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

        /// <summary>A new empty scene with a camera, an EventSystem and a 1920x1080 scaled canvas.</summary>
        public static (Scene scene, GameObject canvas) NewUiScene()
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            var cam = new GameObject("Main Camera", typeof(Camera), typeof(AudioListener)).GetComponent<Camera>();
            cam.tag = "MainCamera";
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = Background;

            var es = new GameObject("EventSystem", typeof(EventSystem));
            // Use the Input System's UI module if that package is installed, else the classic one
            var inputSystemModule = Type.GetType("UnityEngine.InputSystem.UI.InputSystemUIInputModule, Unity.InputSystem");
            if (inputSystemModule != null) es.AddComponent(inputSystemModule);
            else es.AddComponent<StandaloneInputModule>();

            var canvas = new GameObject("Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            var canvasComponent = canvas.GetComponent<Canvas>();
            canvasComponent.renderMode = RenderMode.ScreenSpaceCamera;
            canvasComponent.worldCamera = cam;
            canvasComponent.planeDistance = 10f;
            canvas.AddComponent<SnowfallUi>();
            canvas.AddComponent<CursorSnowTrail>();
            canvas.AddComponent<GramophonePlayer>();
            var scaler = canvas.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.matchWidthOrHeight = 0.5f;
            AddBackdrop(canvas.transform);
            AddWinterDecor(canvas.transform);
            return (scene, canvas);
        }

        static void AddBackdrop(Transform canvas)
        {
            const string path = "Assets/_Project/Art/Backgrounds/WinterWorkshop.png";
            var importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (importer != null && importer.textureType != TextureImporterType.Sprite)
            {
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Single;
                importer.SaveAndReimport();
            }
            var sprite = AssetDatabase.LoadAssetAtPath<Sprite>(path);
            if (sprite == null) return;
            var go = new GameObject("WinterWorkshopBackdrop", typeof(RectTransform), typeof(Image));
            go.transform.SetParent(canvas, false);
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.color = new Color(0.72f, 0.8f, 0.9f, 1f);
            image.preserveAspect = false;
            image.raycastTarget = false;
            Stretch(image.rectTransform);
        }

        /// <summary>Lightweight background detail made only from Canvas text: no texture downloads or Addressables required.</summary>
        static void AddWinterDecor(Transform canvas)
        {
            Snowflake("SnowflakeTopLeft", canvas, new Vector2(0.08f, 0.89f), 90, 0.22f);
            Snowflake("SnowflakeTopRight", canvas, new Vector2(0.91f, 0.84f), 74, 0.17f);
            Snowflake("SnowflakeMidLeft", canvas, new Vector2(0.04f, 0.46f), 52, 0.12f);
            Snowflake("SnowflakeBottomRight", canvas, new Vector2(0.95f, 0.19f), 62, 0.14f);
        }

        static void Snowflake(string name, Transform parent, Vector2 anchor, int size, float alpha)
        {
            var flake = DefaultControls.CreateText(Res);
            flake.name = name;
            flake.transform.SetParent(parent, false);
            var text = flake.GetComponent<Text>();
            text.text = "❄";
            text.fontSize = size;
            text.alignment = TextAnchor.MiddleCenter;
            text.color = new Color(0.55f, 0.9f, 1f, alpha);
            text.raycastTarget = false;
            var rect = text.rectTransform;
            rect.anchorMin = rect.anchorMax = rect.pivot = anchor;
            rect.sizeDelta = new Vector2(size * 1.3f, size * 1.3f);
            rect.anchoredPosition = Vector2.zero;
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
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            HorizontalOrVerticalLayoutGroup g = horizontal
                ? go.AddComponent<HorizontalLayoutGroup>()
                : (HorizontalOrVerticalLayoutGroup)go.AddComponent<VerticalLayoutGroup>();
            ConfigureLayout(g, spacing);
            return go;
        }

        /// <summary>A green panel with padding and a vertical layout.</summary>
        public static GameObject CardPanel(string name, Transform parent, int padding = 32, float spacing = 16)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = Card;
            var outline = go.AddComponent<Outline>();
            outline.effectColor = CardEdge;
            outline.effectDistance = new Vector2(1.5f, -1.5f);
            var layout = go.AddComponent<VerticalLayoutGroup>();
            layout.padding = new RectOffset(padding, padding, padding, padding);
            ConfigureLayout(layout, spacing);
            return go;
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
            go.AddComponent<IceGlassCard>();
            var layout = go.AddComponent<VerticalLayoutGroup>();
            layout.padding = new RectOffset(padding, padding, padding + 6, padding);
            ConfigureLayout(layout, spacing);

            var cap = new GameObject("SnowCap", typeof(RectTransform), typeof(CanvasRenderer), typeof(LayoutElement));
            cap.transform.SetParent(go.transform, false);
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
            return go;
        }

        public static readonly Color GlassText = new Color(0.93f, 0.98f, 1f);

        /// <summary>Light text with a soft shadow so it reads on glass over the night backdrop.</summary>
        public static Text OnGlass(Text t, Color? color = null)
        {
            t.color = color ?? GlassText;
            var s = t.gameObject.AddComponent<Shadow>();
            s.effectColor = new Color(0.01f, 0.04f, 0.1f, 0.6f);
            s.effectDistance = new Vector2(1.5f, -1.5f);
            return t;
        }

        /// <summary>Restyles an input as a dark, see-through slot of ice.</summary>
        public static InputField OnGlass(InputField field)
        {
            field.GetComponent<Image>().color = new Color(0.02f, 0.07f, 0.14f, 0.55f);
            var outline = field.GetComponent<Outline>();
            outline.effectColor = new Color(0.78f, 0.95f, 1f, 0.45f);
            ((Text)field.placeholder).color = new Color(0.8f, 0.92f, 1f, 0.6f);
            return field;
        }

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

        // ---------- controls ----------

        public static Text Label(string name, Transform parent, string text, int size = FontSize,
            FontStyle style = FontStyle.Normal, TextAnchor align = TextAnchor.MiddleCenter)
        {
            var go = DefaultControls.CreateText(Res);
            go.name = name;
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.text = text;
            t.fontSize = size;
            t.fontStyle = style;
            t.alignment = align;
            t.color = new Color(0.93f, 0.98f, 1f);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            go.AddComponent<LayoutElement>().minHeight = size + 16;
            return t;
        }

        public static InputField Input(string name, Transform parent, string placeholder,
            InputField.ContentType type = InputField.ContentType.Standard)
        {
            var go = DefaultControls.CreateInputField(Res);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = InputFill;
            var outline = go.AddComponent<Outline>();
            outline.effectColor = new Color(0.25f, 0.57f, 0.55f, 0.42f);
            outline.effectDistance = new Vector2(1, -1);
            var field = go.GetComponent<InputField>();
            field.contentType = type;
            field.textComponent.fontSize = FontSize;
            field.textComponent.color = Color.white;
            var ph = (Text)field.placeholder;
            ph.text = placeholder;
            ph.fontSize = FontSize;
            ph.color = new Color(MutedText.r, MutedText.g, MutedText.b, 0.7f);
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
            field.GetComponent<LayoutElement>().preferredHeight = height;
            return field;
        }

        public static Button Btn(string name, Transform parent, string label, float width = -1)
        {
            var go = DefaultControls.CreateButton(Res);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.GetComponent<Image>().color = ButtonFill;
            go.AddComponent<ButtonPopAnimator>();
            var colors = go.GetComponent<Button>().colors;
            colors.normalColor = Color.white;
            colors.highlightedColor = new Color(1f, 1f, 1f, 0.9f);
            colors.pressedColor = new Color(0.72f, 0.88f, 0.81f, 1f);
            colors.disabledColor = new Color(0.45f, 0.51f, 0.52f, 0.55f);
            go.GetComponent<Button>().colors = colors;
            var t = go.GetComponentInChildren<Text>();
            t.text = label;
            t.fontSize = FontSize;
            t.fontStyle = FontStyle.Bold;
            t.color = ButtonText;
            var le = go.AddComponent<LayoutElement>();
            le.preferredHeight = RowHeight;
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
            root.GetComponent<Image>().color = new Color(0, 0, 0, 0.2f);

            var scroll = root.GetComponent<ScrollRect>();
            scroll.horizontal = false;
            scroll.movementType = ScrollRect.MovementType.Clamped;
            scroll.scrollSensitivity = 30;
            if (scroll.horizontalScrollbar != null)
            {
                UnityEngine.Object.DestroyImmediate(scroll.horizontalScrollbar.gameObject);
                scroll.horizontalScrollbar = null;
            }
            scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHideAndExpandViewport;

            var content = scroll.content;
            content.anchorMin = new Vector2(0, 1);
            content.anchorMax = new Vector2(1, 1);
            content.pivot = new Vector2(0.5f, 1);
            content.sizeDelta = Vector2.zero;
            var layout = content.gameObject.AddComponent<VerticalLayoutGroup>();
            layout.padding = new RectOffset(12, 12, 12, 12);
            ConfigureLayout(layout, spacing);
            content.gameObject.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            return (root, content);
        }
    }
}
