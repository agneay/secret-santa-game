using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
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

        /// <summary>How far the glow reaches past the button's edge, in canvas units.</summary>
        const float GlowSpread = 22f;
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
                _glow.pixelsPerUnitMultiplier = UiShapes.GlowFeather / GlowSpread; // feather = spread in canvas units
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

        /// <summary>Re-colours the button at runtime, e.g. to mark the selected item in a list.</summary>
        public void SetLook(ButtonLook newLook)
        {
            look = newLook;
            if (_image == null) return; // not awake yet: Awake reads the new look
            var (top, bottom, glow, text) = Colours(newLook);
            var gradient = GetComponent<UiGradient>();
            if (gradient != null) gradient.Set(top, bottom);
            foreach (var t in GetComponentsInChildren<Text>(true)) t.color = text;
            if (_glow != null) _glow.color = new Color(glow.r, glow.g, glow.b, _glow.color.a);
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
            if (_hover > 0f) GiftCursor.SetHover(false);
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
            g.sizeDelta = _rect.sizeDelta * _scale + new Vector2(GlowSpread, GlowSpread) * 2f;
            g.anchoredPosition = _rect.anchoredPosition + new Vector2(0f, -3f);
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
                // faint at rest, a gentle bloom on hover
                gc.a = Mathf.Lerp(gc.a, baseAlpha * (0.35f + 0.85f * hoverTarget), 1f - Mathf.Exp(-10f * dt));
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

        public void OnPointerEnter(PointerEventData e) { _hover = 1f; GiftCursor.SetHover(true); }
        public void OnPointerExit(PointerEventData e) { _hover = 0f; _press = 0f; GiftCursor.SetHover(false); }
        public void OnPointerDown(PointerEventData e) => _press = 1f;
        public void OnPointerUp(PointerEventData e) => _press = 0f;
    }
}
