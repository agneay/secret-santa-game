using System.Collections;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>On Save, a magical letter arcs from the wishlist into Santa's stocking.</summary>
    public sealed class WishlistDeliveryFx : MonoBehaviour
    {
        public Button saveButton;
        Image _stocking;

        void Awake()
        {
            var sock = new GameObject("SantaStocking", typeof(RectTransform), typeof(Image));
            sock.transform.SetParent(saveButton.transform, false);
            _stocking = sock.GetComponent<Image>();
            _stocking.sprite = Resources.Load<Sprite>("SantaStocking");
            _stocking.preserveAspect = true;
            _stocking.raycastTarget = false;
            var r = _stocking.rectTransform;
            r.anchorMin = r.anchorMax = new Vector2(1f, 1f);
            r.pivot = new Vector2(.75f, .15f);
            r.sizeDelta = new Vector2(105, 105);
            r.anchoredPosition = new Vector2(18, 8);
            saveButton.onClick.AddListener(() => StartCoroutine(Deliver()));
        }

        IEnumerator Deliver()
        {
            var canvas = GetComponentInParent<Canvas>();
            var letterGo = new GameObject("FlyingWishlistLetter", typeof(RectTransform), typeof(Image));
            letterGo.transform.SetParent(canvas.transform, false);
            var letter = letterGo.GetComponent<Image>();
            letter.sprite = Resources.Load<Sprite>("MagicLetter");
            letter.preserveAspect = true;
            letter.raycastTarget = false;
            var rect = letter.rectTransform;
            rect.sizeDelta = new Vector2(92, 72);
            var start = RectTransformUtility.WorldToScreenPoint(null, transform.position);
            var end = RectTransformUtility.WorldToScreenPoint(null, _stocking.transform.position);
            rect.position = start;
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / .7f)
            {
                rect.position = Vector3.Lerp(start, end, t) + Vector3.up * Mathf.Sin(t * Mathf.PI) * 180f;
                rect.localRotation = Quaternion.Euler(0, 0, Mathf.Lerp(-18, 22, t));
                rect.localScale = Vector3.one * (1f - .35f * t);
                yield return null;
            }
            Destroy(letterGo);
            var baseScale = _stocking.transform.localScale;
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / .25f)
            {
                _stocking.transform.localScale = baseScale * (1f + Mathf.Sin(t * Mathf.PI) * .3f);
                yield return null;
            }
            _stocking.transform.localScale = baseScale;
        }
    }
}
