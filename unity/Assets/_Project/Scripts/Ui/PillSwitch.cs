using System;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>An iOS-style on/off switch: a rounded track with a knob that slides across.</summary>
    public sealed class PillSwitch : MonoBehaviour, IPointerClickHandler, IPointerEnterHandler, IPointerExitHandler
    {
        public Action<bool> onChanged;

        static readonly Color OnColour = new Color(0.25f, 0.78f, 0.58f, 1f);
        static readonly Color OffColour = new Color(0.35f, 0.45f, 0.6f, 0.55f);

        Image _track;
        RectTransform _knob;
        bool _on;
        float _t;

        public bool IsOn => _on;

        public static PillSwitch Create(Transform parent, bool on)
        {
            var go = new GameObject("Switch", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            go.transform.SetParent(parent, false);
            var le = go.GetComponent<LayoutElement>();
            le.minWidth = le.preferredWidth = 76f;
            le.minHeight = le.preferredHeight = 42f;
            le.flexibleWidth = 0f;
            var track = go.GetComponent<Image>();
            var round = go.AddComponent<RoundedImage>();
            round.radius = 21f;
            round.Apply();

            var knobGo = new GameObject("Knob", typeof(RectTransform), typeof(Image));
            knobGo.transform.SetParent(go.transform, false);
            var knobImage = knobGo.GetComponent<Image>();
            knobImage.raycastTarget = false;
            var knobRound = knobGo.AddComponent<RoundedImage>();
            knobRound.radius = 17f;
            knobRound.Apply();
            knobImage.color = Color.white;
            var k = knobImage.rectTransform;
            k.anchorMin = k.anchorMax = new Vector2(0f, 0.5f);
            k.pivot = new Vector2(0.5f, 0.5f);
            k.sizeDelta = new Vector2(34f, 34f);

            var s = go.AddComponent<PillSwitch>();
            s._track = track;
            s._knob = k;
            s._on = on;
            s._t = on ? 1f : 0f;
            s.Paint();
            return s;
        }

        public void SetWithoutNotify(bool on) => _on = on;

        public void OnPointerClick(PointerEventData e)
        {
            _on = !_on;
            onChanged?.Invoke(_on);
        }

        public void OnPointerEnter(PointerEventData e) => GiftCursor.SetHover(true);
        public void OnPointerExit(PointerEventData e) => GiftCursor.SetHover(false);

        void Update()
        {
            var target = _on ? 1f : 0f;
            if (Mathf.Approximately(_t, target)) return;
            _t = Mathf.MoveTowards(_t, target, Time.unscaledDeltaTime * 6f);
            Paint();
        }

        void Paint()
        {
            var e = _t * _t * (3f - 2f * _t);
            _track.color = Color.Lerp(OffColour, OnColour, e);
            _knob.anchoredPosition = new Vector2(Mathf.Lerp(21f, 55f, e), 0f);
        }
    }
}
