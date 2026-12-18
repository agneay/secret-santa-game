using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// The sign-up transition: the glass card frosts over and cracks, bursts into ice shards
    /// (with a shockwave, a flash and the snow cap knocked off), the panels swap while it is
    /// hidden, then the card re-forms. <see cref="Shake"/> is the small "nope" for errors.
    /// </summary>
    public sealed class IceBurstTransition : MonoBehaviour
    {
        public RectTransform card;
        public float freezeTime = 0.34f;
        public float reformTime = 0.55f;
        public int shardCount = 52;

        public bool Playing { get; private set; }

        CanvasGroup _group;
        Image _fill, _frost, _cracks;
        Coroutine _routine;
        Vector2 _home;

        void Awake()
        {
            if (card == null) return;
            _group = card.GetComponent<CanvasGroup>();
            if (_group == null) _group = card.gameObject.AddComponent<CanvasGroup>();
            _home = card.anchoredPosition;
            _fill = Overlay("FreezeFill", WinterSprites.GlassPanel, true);
            _frost = Overlay("FreezeFrost", WinterSprites.EdgeFrost, false);
            _cracks = Overlay("FreezeCracks", WinterSprites.Cracks, false);
        }

        /// <summary>Freeze, shatter, call <paramref name="atPeak"/> while the card is hidden, re-form.</summary>
        public void Play(Action atPeak)
        {
            if (card == null || !isActiveAndEnabled) { atPeak?.Invoke(); return; }
            if (_routine != null) { StopCoroutine(_routine); Restore(); }
            _routine = StartCoroutine(Burst(atPeak));
        }

        /// <summary>A short frosty shudder, for a failed attempt.</summary>
        public void Shake()
        {
            if (card == null || Playing || !isActiveAndEnabled) return;
            _routine = StartCoroutine(Shudder());
        }

        IEnumerator Burst(Action atPeak)
        {
            Playing = true;
            _group.blocksRaycasts = false;
            var home = _home;
            SetOverlays(true);

            // 1. Freeze: the pane whitens, frost creeps in, cracks spread, the card trembles
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / freezeTime)
            {
                var e = t * t;
                SetAlpha(_fill, 0.5f * e);
                SetAlpha(_frost, Mathf.Min(1f, t * 1.6f));
                SetAlpha(_cracks, Mathf.SmoothStep(0f, 1f, (t - 0.3f) / 0.7f));
                _cracks.rectTransform.localScale = Vector3.one * Mathf.Lerp(0.6f, 1f, t);
                card.anchoredPosition = home + UnityEngine.Random.insideUnitCircle * (7f * e);
                card.localScale = Vector3.one * (1f - 0.03f * e);
                yield return null;
            }

            // 2. Burst
            card.anchoredPosition = home;
            var layer = IceFx.Layer(card.parent, "IceFx", reuse: true);
            layer.SetAsLastSibling();
            Shatter(layer);
            StartCoroutine(Flash(layer));
            StartCoroutine(Shockwave(layer));
            foreach (var cap in card.GetComponentsInChildren<SnowCap>())
                foreach (var world in cap.ShakeOff())
                    SnowChunk(layer, world);

            _group.alpha = 0f;
            SetAlpha(_cracks, 0f);
            SetAlpha(_fill, 0f);
            atPeak?.Invoke();
            Canvas.ForceUpdateCanvases();
            LayoutRebuilder.ForceRebuildLayoutImmediate(card);
            yield return new WaitForSecondsRealtime(0.14f);

            // 3. Re-form with a little overshoot while the frost melts away
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / reformTime)
            {
                _group.alpha = Mathf.SmoothStep(0f, 1f, Mathf.Min(1f, t * 1.8f));
                card.localScale = Vector3.one * Mathf.LerpUnclamped(0.86f, 1f, EaseOutBack(t));
                SetAlpha(_frost, 0.8f * (1f - t));
                yield return null;
            }
            Restore();
        }

        IEnumerator Shudder()
        {
            var home = _home;
            _frost.enabled = true;
            SetAlpha(_frost, 0f);
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / 0.4f)
            {
                var decay = 1f - t;
                card.anchoredPosition = home + new Vector2(Mathf.Sin(t * 42f) * 10f * decay, 0);
                SetAlpha(_frost, 0.6f * Mathf.Sin(t * Mathf.PI));
                yield return null;
            }
            card.anchoredPosition = home;
            SetAlpha(_frost, 0f);
            _frost.enabled = false;
            _routine = null;
        }

        void Restore()
        {
            _group.alpha = 1f;
            _group.blocksRaycasts = true;
            card.localScale = Vector3.one;
            card.anchoredPosition = _home;
            SetOverlays(false);
            Playing = false;
            _routine = null;
        }

        void Shatter(RectTransform layer)
        {
            var r = card.rect;
            var centre = (Vector2)layer.InverseTransformPoint(card.TransformPoint(r.center));
            for (var i = 0; i < shardCount; i++)
            {
                var local = new Vector2(UnityEngine.Random.Range(r.xMin, r.xMax), UnityEngine.Random.Range(r.yMin, r.yMax));
                var at = (Vector2)layer.InverseTransformPoint(card.TransformPoint(local));
                var dir = (at - centre).normalized;
                if (dir == Vector2.zero) dir = UnityEngine.Random.insideUnitCircle.normalized;
                var speed = UnityEngine.Random.Range(320f, 900f);
                IceFx.Shard(layer, at, dir * speed + Vector2.up * 160f, UnityEngine.Random.Range(18f, 66f),
                    UnityEngine.Random.Range(0.8f, 1.3f), 1500f);
            }
            for (var i = 0; i < 34; i++)
            {
                var spark = IceFx.NewImage(layer, WinterSprites.SoftDot, "IceSparkle");
                var s = UnityEngine.Random.Range(4f, 10f);
                spark.rectTransform.sizeDelta = new Vector2(s, s);
                spark.rectTransform.anchoredPosition = centre + UnityEngine.Random.insideUnitCircle * 60f;
                spark.color = new Color(0.9f, 0.98f, 1f, 1f);
                IceFx.Particle(spark, UnityEngine.Random.insideUnitCircle.normalized * UnityEngine.Random.Range(500f, 1100f),
                    UnityEngine.Random.Range(0.45f, 0.8f), 400f, 0f, drag: 2.2f, scaleTo: 0.3f);
            }
        }

        static void SnowChunk(RectTransform layer, Vector3 world)
        {
            var chunk = IceFx.NewImage(layer, WinterSprites.SoftDot, "SnowChunk");
            var s = UnityEngine.Random.Range(10f, 22f);
            chunk.rectTransform.sizeDelta = new Vector2(s, s * 0.8f);
            chunk.rectTransform.anchoredPosition = layer.InverseTransformPoint(world);
            chunk.color = Color.white;
            IceFx.Particle(chunk, new Vector2(UnityEngine.Random.Range(-110f, 110f), UnityEngine.Random.Range(80f, 260f)),
                UnityEngine.Random.Range(1f, 1.4f), 1100f, 0f, drag: 0.3f, scaleTo: 0.7f);
        }

        IEnumerator Flash(RectTransform layer)
        {
            var flash = IceFx.NewImage(layer, null, "IceFlash");
            var rt = flash.rectTransform;
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one; rt.offsetMin = rt.offsetMax = Vector2.zero;
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / 0.32f)
            {
                flash.color = new Color(0.86f, 0.96f, 1f, 0.5f * (1f - t) * (1f - t));
                yield return null;
            }
            Destroy(flash.gameObject);
        }

        IEnumerator Shockwave(RectTransform layer)
        {
            var ring = IceFx.NewImage(layer, WinterSprites.Ring, "IceShockwave");
            ring.rectTransform.anchoredPosition = layer.InverseTransformPoint(card.TransformPoint(card.rect.center));
            var size = Mathf.Max(card.rect.width, card.rect.height);
            ring.rectTransform.sizeDelta = new Vector2(size, size);
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / 0.6f)
            {
                var e = 1f - Mathf.Pow(1f - t, 3f);
                ring.rectTransform.localScale = Vector3.one * Mathf.Lerp(0.25f, 2.4f, e);
                ring.color = new Color(0.85f, 0.97f, 1f, 0.9f * (1f - t));
                yield return null;
            }
            Destroy(ring.gameObject);
        }

        Image Overlay(string name, Sprite sprite, bool sliced)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            go.transform.SetParent(card, false);
            go.GetComponent<LayoutElement>().ignoreLayout = true;
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.type = sliced ? Image.Type.Sliced : Image.Type.Simple;
            image.raycastTarget = false;
            image.color = new Color(0.9f, 0.98f, 1f, 0f);
            var rt = image.rectTransform;
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one; rt.offsetMin = rt.offsetMax = Vector2.zero;
            image.enabled = false;
            return image;
        }

        void SetOverlays(bool on)
        {
            foreach (var i in new[] { _fill, _frost, _cracks })
            {
                SetAlpha(i, 0f);
                i.enabled = on;
                i.rectTransform.localScale = Vector3.one;
            }
        }

        static void SetAlpha(Image image, float a)
        {
            var c = image.color; c.a = a; image.color = c;
        }

        static float EaseOutBack(float t)
        {
            const float c1 = 1.70158f, c3 = c1 + 1f;
            return 1f + c3 * Mathf.Pow(t - 1f, 3f) + c1 * Mathf.Pow(t - 1f, 2f);
        }
    }
}
