using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Gives an Image a smooth rounded-rectangle shape (or outline) at runtime.</summary>
    [RequireComponent(typeof(Image))]
    public sealed class RoundedImage : MonoBehaviour
    {
        public float radius = 22f;
        public bool ring;

        void Awake() => Apply();

        public void Apply()
        {
            var image = GetComponent<Image>();
            image.sprite = ring ? UiShapes.RoundedRing : UiShapes.Rounded;
            image.type = Image.Type.Sliced;
            image.fillCenter = true;
            image.pixelsPerUnitMultiplier = UiShapes.BakedRadius / Mathf.Max(2f, radius);
        }
    }

    /// <summary>
    /// Vertical two-colour gradient for any UI graphic (Image or Text). The colours multiply the
    /// graphic's own colour, so a white Image shows the gradient exactly.
    /// </summary>
    [AddComponentMenu("UI/Effects/Secret Santa Gradient")]
    public sealed class UiGradient : BaseMeshEffect
    {
        public Color top = Color.white;
        public Color bottom = Color.white;

        static readonly List<UIVertex> Verts = new List<UIVertex>();

        public void Set(Color topColor, Color bottomColor)
        {
            top = topColor;
            bottom = bottomColor;
            if (graphic != null) graphic.SetVerticesDirty();
        }

        public override void ModifyMesh(VertexHelper vh)
        {
            if (!IsActive() || vh.currentVertCount == 0) return;
            Verts.Clear();
            vh.GetUIVertexStream(Verts);
            float min = float.MaxValue, max = float.MinValue;
            foreach (var v in Verts)
            {
                if (v.position.y < min) min = v.position.y;
                if (v.position.y > max) max = v.position.y;
            }
            var span = Mathf.Max(0.0001f, max - min);
            for (var i = 0; i < Verts.Count; i++)
            {
                var v = Verts[i];
                var c = Color.Lerp(bottom, top, (v.position.y - min) / span);
                v.color = (Color32)((Color)v.color * c);
                Verts[i] = v;
            }
            vh.Clear();
            vh.AddUIVertexTriangleStream(Verts);
        }
    }

    public enum ButtonLook
    {
        Gold,       // main call to action: warm gold with dark text
        Berry,      // festive red
        Pine,       // evergreen
        Ice,        // cool blue
        Glass,      // quiet frosted button
        Danger      // muted red for leaving / signing out
    }

    /// <summary>
    /// Skins a Button: rounded pill with a gradient, a soft coloured glow that grows on hover,
    /// a shine that sweeps across now and then, and a press squash. Swaps state colours for motion,
    /// so the button never flashes grey. Disabled buttons fade instead.
    /// </summary>
    [RequireComponent(typeof(Button))]
    public sealed class ButtonSkin : MonoBehaviour, IPointerEnterHandler, IPointerExitHandler,
        IPointerDownHandler, IPointerUpHandler
    {
        public ButtonLook look = ButtonLook.Pine;
        public float radius = 26f;
        public bool shine = true;
        public TextAnchor textAlign = TextAnchor.MiddleCenter;

        Button _button;
        Image _image, _glow;
        RectTransform _rect, _shine;
        CanvasGroup _group;
        float _hover, _press, _shineClock, _scale = 1f;

        void Awake()
        {
            _button = GetComponent<Button>();
            _image = GetComponent<Image>();
            _rect = (RectTransform)transform;
            _group = GetComponent<CanvasGroup>();
            if (_group == null) _group = gameObject.AddComponent<CanvasGroup>();

            // the old hover/press scaler would fight ours
            var pop = GetComponent<ButtonPopAnimator>();
            if (pop != null) pop.enabled = false;
            foreach (var o in GetComponents<Shadow>()) o.enabled = false;

            _image.sprite = UiShapes.Rounded;
            _image.type = Image.Type.Sliced;
            _image.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            _image.color = Color.white;
            var (top, bottom, glow, text) = Colours(look);
            var gradient = GetComponent<UiGradient>();
            if (gradient == null) gradient = gameObject.AddComponent<UiGradient>();
            gradient.Set(top, bottom);

            var colors = _button.colors;
            colors.normalColor = colors.highlightedColor = colors.pressedColor = colors.selectedColor = Color.white;
            colors.disabledColor = new Color(0.75f, 0.78f, 0.82f, 1f);
            colors.fadeDuration = 0.12f;
            _button.colors = colors;

            // A clone of a skinned button (e.g. a list item template) arrives with our old children
            var oldClip = transform.Find("ShineClip");
            if (oldClip != null) Destroy(oldClip.gameObject);

            // Soft glow: a sibling drawn just before the button, so it sits behind it
            if (transform.parent != null)
            {
                var glowGo = new GameObject(name + "Glow", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
                glowGo.GetComponent<LayoutElement>().ignoreLayout = true;
                glowGo.transform.SetParent(transform.parent, false);
                glowGo.transform.SetSiblingIndex(transform.GetSiblingIndex());
                _glow = glowGo.GetComponent<Image>();
                _glow.sprite = UiShapes.Glow;
                _glow.type = Image.Type.Sliced;
                _glow.color = glow;
                _glow.raycastTarget = false;
            }

            if (shine)
            {
                var clip = new GameObject("ShineClip", typeof(RectTransform), typeof(RectMask2D), typeof(LayoutElement));
                clip.GetComponent<LayoutElement>().ignoreLayout = true;
                clip.transform.SetParent(transform, false);
                clip.transform.SetSiblingIndex(1);
                var c = (RectTransform)clip.transform;
                c.anchorMin = Vector2.zero;
                c.anchorMax = Vector2.one;
                c.offsetMin = new Vector2(3, 3);
                c.offsetMax = new Vector2(-3, -3);
                var s = new GameObject("Shine", typeof(RectTransform), typeof(Image));
                s.transform.SetParent(clip.transform, false);
                var si = s.GetComponent<Image>();
                si.sprite = WinterSprites.Streak;
                si.color = new Color(1f, 1f, 1f, look == ButtonLook.Glass ? 0.16f : 0.34f);
                si.raycastTarget = false;
                _shine = si.rectTransform;
                _shine.anchorMin = _shine.anchorMax = new Vector2(0f, 0.5f);
                _shine.localRotation = Quaternion.Euler(0, 0, -20f);
                _shineClock = Random.Range(0f, 4f);
            }

            foreach (var t in GetComponentsInChildren<Text>(true))
            {
                t.font = UiFonts.Display;
                t.fontStyle = FontStyle.Normal;
                t.color = text;
                t.alignment = textAlign;
                t.horizontalOverflow = HorizontalWrapMode.Wrap;
                t.verticalOverflow = VerticalWrapMode.Truncate;
                t.resizeTextForBestFit = true;
                t.resizeTextMaxSize = Mathf.Max(t.fontSize, 14);
                t.resizeTextMinSize = Mathf.Min(14, t.resizeTextMaxSize);
                var tr = t.rectTransform;
                tr.offsetMin = new Vector2(Mathf.Max(tr.offsetMin.x, textAlign == TextAnchor.MiddleLeft ? 24f : 14f), 4f);
                tr.offsetMax = new Vector2(-14f, -4f);
            }
        }

        static (Color top, Color bottom, Color glow, Color text) Colours(ButtonLook look) => look switch
        {
            ButtonLook.Gold => (UiPalette.GoldTop, UiPalette.GoldBottom, new Color(1f, 0.7f, 0.25f, 0.28f), UiPalette.Ink),
            ButtonLook.Berry => (UiPalette.BerryTop, UiPalette.BerryBottom, new Color(1f, 0.25f, 0.3f, 0.26f), UiPalette.Snow),
            ButtonLook.Ice => (UiPalette.IceTop, UiPalette.IceBottom, new Color(0.35f, 0.7f, 1f, 0.28f), UiPalette.Snow),
            ButtonLook.Glass => (new Color(0.75f, 0.9f, 1f, 0.3f), new Color(0.45f, 0.65f, 0.9f, 0.2f), new Color(0.6f, 0.85f, 1f, 0.14f), UiPalette.Snow),
            ButtonLook.Danger => (new Color(0.55f, 0.24f, 0.3f, 0.95f), new Color(0.38f, 0.1f, 0.17f, 0.95f), new Color(0.9f, 0.3f, 0.35f, 0.16f), UiPalette.Snow),
            _ => (UiPalette.PineTop, UiPalette.PineBottom, new Color(0.3f, 1f, 0.75f, 0.22f), UiPalette.Snow)
        };

        void OnEnable()
        {
            if (_glow != null) _glow.gameObject.SetActive(true);
        }

        void OnDisable()
        {
            _hover = _press = 0f;
            transform.localScale = Vector3.one;
            if (_glow != null) _glow.gameObject.SetActive(false);
        }

        void OnDestroy()
        {
            if (_glow != null && _glow.gameObject.scene.isLoaded) Destroy(_glow.gameObject);
        }

        void LateUpdate()
        {
            if (_glow == null) return;
            var g = _glow.rectTransform;
            if (g.parent != _rect.parent) return;
            g.anchorMin = _rect.anchorMin;
            g.anchorMax = _rect.anchorMax;
            g.pivot = _rect.pivot;
            g.sizeDelta = _rect.sizeDelta + new Vector2(64f, 64f) * _scale;
            g.anchoredPosition = _rect.anchoredPosition + new Vector2(0f, -6f);
            g.localScale = Vector3.one;
        }

        void Update()
        {
            var dt = Time.unscaledDeltaTime;
            var interactable = _button.IsInteractable();
            var hoverTarget = interactable ? _hover : 0f;
            var scaleTarget = 1f + 0.045f * hoverTarget - 0.07f * (interactable ? _press : 0f);
            _scale = Mathf.Lerp(_scale, scaleTarget, 1f - Mathf.Exp(-18f * dt));
            transform.localScale = new Vector3(_scale, _scale, 1f);

            _group.alpha = Mathf.MoveTowards(_group.alpha, interactable ? 1f : 0.5f, dt * 4f);

            if (_glow != null)
            {
                var gc = _glow.color;
                var baseAlpha = Colours(look).glow.a * (interactable ? 1f : 0f);
                gc.a = Mathf.Lerp(gc.a, baseAlpha * (0.6f + 1.8f * hoverTarget), 1f - Mathf.Exp(-10f * dt));
                _glow.color = gc;
            }

            if (_shine != null)
            {
                _shineClock += dt * (1f + hoverTarget * 2.5f);
                const float period = 4.2f, sweep = 0.9f;
                var w = _rect.rect.width;
                _shine.sizeDelta = new Vector2(70f, _rect.rect.height * 2.2f);
                var t = Mathf.Clamp01((_shineClock % period) / sweep);
                t = t * t * (3f - 2f * t);
                _shine.anchoredPosition = new Vector2(Mathf.Lerp(-90f, w + 90f, t), 0f);
            }
        }

        public void OnPointerEnter(PointerEventData e) => _hover = 1f;
        public void OnPointerExit(PointerEventData e) { _hover = 0f; _press = 0f; }
        public void OnPointerDown(PointerEventData e) => _press = 1f;
        public void OnPointerUp(PointerEventData e) => _press = 0f;
    }

    /// <summary>
    /// Skins an InputField: rounded dark-ice slot, modern font, and a ring that lights up
    /// in ice blue while the field has focus.
    /// </summary>
    [RequireComponent(typeof(InputField))]
    public sealed class FieldSkin : MonoBehaviour, ISelectHandler, IDeselectHandler
    {
        public float radius = 18f;

        Image _ring;
        float _focus;

        void Awake()
        {
            var field = GetComponent<InputField>();
            var image = GetComponent<Image>();
            image.sprite = UiShapes.Rounded;
            image.type = Image.Type.Sliced;
            image.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            image.color = UiPalette.FieldFill;
            foreach (var o in GetComponents<Shadow>()) o.enabled = false; // Outline derives from Shadow

            var colors = field.colors;
            colors.normalColor = colors.highlightedColor = colors.pressedColor = colors.selectedColor = Color.white;
            colors.disabledColor = new Color(1f, 1f, 1f, 0.5f);
            field.colors = colors;
            field.selectionColor = new Color(0.45f, 0.75f, 1f, 0.45f);
            field.caretColor = UiPalette.Ice;
            field.customCaretColor = true;
            field.caretWidth = 2;

            var ringGo = new GameObject("FocusRing", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            ringGo.GetComponent<LayoutElement>().ignoreLayout = true;
            ringGo.transform.SetParent(transform, false);
            ringGo.transform.SetAsFirstSibling();
            _ring = ringGo.GetComponent<Image>();
            _ring.sprite = UiShapes.RoundedRing;
            _ring.type = Image.Type.Sliced;
            _ring.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            _ring.raycastTarget = false;
            _ring.color = UiPalette.FieldEdge;
            var r = _ring.rectTransform;
            r.anchorMin = Vector2.zero;
            r.anchorMax = Vector2.one;
            r.offsetMin = r.offsetMax = Vector2.zero;

            if (field.textComponent != null)
            {
                field.textComponent.font = UiFonts.Body;
                field.textComponent.fontStyle = FontStyle.Normal;
                field.textComponent.color = UiPalette.Snow;
                Pad(field.textComponent.rectTransform);
            }
            if (field.placeholder is Text ph)
            {
                ph.font = UiFonts.Italic;
                ph.fontStyle = FontStyle.Normal;
                ph.color = new Color(UiPalette.Frost.r, UiPalette.Frost.g, UiPalette.Frost.b, 0.55f);
                ph.horizontalOverflow = HorizontalWrapMode.Wrap;
                ph.resizeTextForBestFit = field.lineType == InputField.LineType.SingleLine;
                ph.resizeTextMaxSize = ph.fontSize;
                ph.resizeTextMinSize = Mathf.Min(14, ph.fontSize);
                Pad(ph.rectTransform);
            }
        }

        static void Pad(RectTransform rt)
        {
            rt.offsetMin = new Vector2(Mathf.Max(rt.offsetMin.x, 22f), rt.offsetMin.y);
            rt.offsetMax = new Vector2(Mathf.Min(rt.offsetMax.x, -22f), rt.offsetMax.y);
        }

        void Update()
        {
            var c = Color.Lerp(UiPalette.FieldEdge, UiPalette.FieldFocus, _focus);
            _ring.color = Color.Lerp(_ring.color, c, 1f - Mathf.Exp(-14f * Time.unscaledDeltaTime));
        }

        public void OnSelect(BaseEventData e) => _focus = 1f;
        public void OnDeselect(BaseEventData e) => _focus = 0f;
    }

    /// <summary>A frosted glass panel: rounded translucent fill with a thin bright rim.</summary>
    [RequireComponent(typeof(Image))]
    public sealed class GlassPanel : MonoBehaviour
    {
        public float radius = 28f;
        public Color fill = UiPalette.GlassFill;
        public Color edge = UiPalette.GlassEdge;

        void Awake()
        {
            var image = GetComponent<Image>();
            image.sprite = UiShapes.Rounded;
            image.type = Image.Type.Sliced;
            image.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            image.color = fill;
            foreach (var o in GetComponents<Shadow>()) o.enabled = false;

            var rim = new GameObject("Rim", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            rim.GetComponent<LayoutElement>().ignoreLayout = true;
            rim.transform.SetParent(transform, false);
            rim.transform.SetAsFirstSibling();
            var ri = rim.GetComponent<Image>();
            ri.sprite = UiShapes.RoundedRing;
            ri.type = Image.Type.Sliced;
            ri.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            ri.color = edge;
            ri.raycastTarget = false;
            var rt = ri.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = rt.offsetMax = Vector2.zero;
        }
    }
}
