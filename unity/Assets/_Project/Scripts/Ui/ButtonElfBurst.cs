using System.Collections;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>An elf springs out of a button on hover/click; this is a sequence, not a static decoration.</summary>
    [RequireComponent(typeof(Button))]
    public sealed class ButtonElfBurst : MonoBehaviour, IPointerEnterHandler, IPointerClickHandler
    {
        Image _elf;
        Coroutine _routine;

        void Awake()
        {
            var go = new GameObject("ButtonElfBurst", typeof(RectTransform), typeof(Image));
            go.transform.SetParent(transform, false);
            _elf = go.GetComponent<Image>();
            _elf.sprite = Resources.Load<Sprite>("ElfMascot");
            _elf.preserveAspect = true;
            _elf.raycastTarget = false;
            var r = _elf.rectTransform;
            r.anchorMin = r.anchorMax = new Vector2(.5f, 1f);
            r.pivot = new Vector2(.5f, 0f);
            r.sizeDelta = new Vector2(170, 170);
            _elf.color = new Color(1, 1, 1, 0);
            r.localScale = Vector3.zero;
        }

        public void OnPointerEnter(PointerEventData eventData) => Play(false);
        public void OnPointerClick(PointerEventData eventData) => Play(true);

        void Play(bool excited)
        {
            if (_elf.sprite == null || _routine != null) return;
            _routine = StartCoroutine(Burst(excited ? 1.1f : .75f));
        }

        IEnumerator Burst(float height)
        {
            var r = _elf.rectTransform;
            const float duration = .52f;
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / duration)
            {
                var arc = Mathf.Sin(t * Mathf.PI) * height;
                r.anchoredPosition = new Vector2(0, arc * 115f);
                r.localScale = Vector3.one * Mathf.Sin(Mathf.Min(1f, t * 2f) * Mathf.PI * .5f) * (1f + arc * .12f);
                _elf.color = new Color(1, 1, 1, Mathf.Sin(t * Mathf.PI));
                yield return null;
            }
            r.anchoredPosition = Vector2.zero;
            r.localScale = Vector3.zero;
            _elf.color = new Color(1, 1, 1, 0);
            _routine = null;
        }
    }
}
