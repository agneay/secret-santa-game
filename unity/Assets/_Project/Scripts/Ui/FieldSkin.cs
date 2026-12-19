using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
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

            // one-line fields: text and placeholder sit in the middle of the box, not at its top
            if (field.lineType == InputField.LineType.SingleLine)
            {
                if (field.textComponent != null) field.textComponent.alignment = TextAnchor.MiddleLeft;
                if (field.placeholder is Text single) single.alignment = TextAnchor.MiddleLeft;
            }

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
}
