using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// The big snowflake transition. A spiral of snowflakes swirls in towards the centre while a
    /// crystal snowflake spins and grows until it fills the screen; at the peak there's a flash
    /// and a shockwave, the caller's action runs (show the match, or load the next scene), then
    /// everything bursts outwards and clears. It lives on its own overlay canvas that survives
    /// scene loads, so <see cref="LoadScene"/> doubles as the page transition.
    /// </summary>
    public sealed class SnowSwirl : MonoBehaviour
    {
        const float IntroTime = 0.95f;
        const float HoldTime = 0.12f;
        const float OutroTime = 0.8f;
        const int SwirlCount = 42;

        static SnowSwirl _instance;

        public static bool Playing => _instance != null;

        /// <summary>Swirl, run <paramref name="atPeak"/> while the screen is covered, clear.</summary>
        public static void Play(Action atPeak, Action done = null)
        {
            if (_instance != null)
            {
                atPeak?.Invoke();
                done?.Invoke();
                return;
            }
            var go = new GameObject("SnowSwirlTransition");
            DontDestroyOnLoad(go);
            _instance = go.AddComponent<SnowSwirl>();
            _instance.StartCoroutine(_instance.Run(atPeak, done));
        }

        /// <summary>Page transition: swirl in, load <paramref name="sceneName"/>, swirl out on the new page.</summary>
        public static void LoadScene(string sceneName) => Play(() => SceneManager.LoadScene(sceneName));

        sealed class Flake
        {
            public RectTransform Rect;
            public Image Image;
            public float Angle, Radius, Spin, Size;
        }

        readonly List<Flake> _flakes = new List<Flake>();
        RectTransform _root;
        Image _veil, _flash, _crystal, _ring;

        void Build()
        {
            var canvas = gameObject.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 5000;
            var scaler = gameObject.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.matchWidthOrHeight = 0.5f;
            gameObject.AddComponent<GraphicRaycaster>();
            _root = (RectTransform)transform;

            _veil = NewImage("Veil", null, Vector2.zero, true);
            _veil.color = new Color(0.03f, 0.08f, 0.2f, 0f);
            _veil.raycastTarget = true; // swallow clicks while it plays

            for (var i = 0; i < SwirlCount; i++)
            {
                var size = UnityEngine.Random.Range(18f, 54f);
                var img = NewImage("SwirlFlake", i % 4 == 0 ? UiShapes.Dot : WinterSprites.Snowflake, new Vector2(size, size), false);
                img.color = new Color(0.9f, 0.97f, 1f, 0f);
                var arm = i % 3;
                _flakes.Add(new Flake
                {
                    Rect = img.rectTransform,
                    Image = img,
                    Angle = arm * 120f * Mathf.Deg2Rad + i * 0.31f,
                    Radius = 700f + i * 22f,
                    Spin = UnityEngine.Random.Range(-260f, 260f),
                    Size = size
                });
            }

            _crystal = NewImage("Crystal", WinterSprites.Snowflake, new Vector2(300f, 300f), false);
            _crystal.color = new Color(1f, 1f, 1f, 0f);
            _ring = NewImage("Shockwave", WinterSprites.Ring, new Vector2(200f, 200f), false);
            _ring.color = new Color(0.75f, 0.93f, 1f, 0f);
            _flash = NewImage("Flash", null, Vector2.zero, true);
            _flash.color = new Color(0.92f, 0.98f, 1f, 0f);
        }

        Image NewImage(string name, Sprite sprite, Vector2 size, bool stretch)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(transform, false);
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.raycastTarget = false;
            var rt = image.rectTransform;
            if (stretch)
            {
                rt.anchorMin = Vector2.zero;
                rt.anchorMax = Vector2.one;
                rt.offsetMin = rt.offsetMax = Vector2.zero;
            }
            else
            {
                rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0.5f, 0.5f);
                rt.sizeDelta = size;
            }
            return image;
        }

        IEnumerator Run(Action atPeak, Action done)
        {
            Build();
            var diag = 2600f;

            // 1. swirl in: flakes spiral to the centre, the crystal spins up and grows to cover
            for (var t = 0f; t < IntroTime; t += Time.unscaledDeltaTime)
            {
                var p = Mathf.Clamp01(t / IntroTime);
                var ease = p * p * (3f - 2f * p);
                diag = Mathf.Max(2000f, Mathf.Max(_root.rect.width, _root.rect.height) * 1.6f);

                _veil.color = new Color(0.03f, 0.08f, 0.2f, 0.92f * Mathf.Pow(p, 1.6f));
                foreach (var f in _flakes)
                {
                    var r = f.Radius * (1f - ease) + 30f * Mathf.Sin(p * 9f + f.Angle);
                    var a = f.Angle + ease * 5.5f;
                    f.Rect.anchoredPosition = new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                    f.Rect.localRotation = Quaternion.Euler(0f, 0f, f.Spin * t);
                    var s = Mathf.Lerp(1f, 0.4f, ease);
                    f.Rect.localScale = new Vector3(s, s, 1f);
                    f.Image.color = new Color(0.9f, 0.97f, 1f, Mathf.Clamp01(p * 3f) * (1f - 0.6f * ease));
                }

                var grow = Mathf.Pow(p, 3f);
                var crystalScale = Mathf.Lerp(0.05f, diag / 300f, grow);
                _crystal.rectTransform.localScale = new Vector3(crystalScale, crystalScale, 1f);
                _crystal.rectTransform.localRotation = Quaternion.Euler(0f, 0f, -720f * ease);
                _crystal.color = new Color(1f, 1f, 1f, Mathf.Clamp01(p * 2.5f));
                _flash.color = new Color(0.92f, 0.98f, 1f, Mathf.Clamp01((p - 0.75f) * 4f));
                yield return null;
            }

            // 2. peak: fully covered, run the action
            _flash.color = new Color(0.92f, 0.98f, 1f, 1f);
            _veil.color = new Color(0.03f, 0.08f, 0.2f, 1f);
            foreach (var f in _flakes)
            {
                f.Angle = UnityEngine.Random.Range(0f, Mathf.PI * 2f);
                f.Radius = UnityEngine.Random.Range(600f, 1300f);
            }
            try { atPeak?.Invoke(); }
            catch (Exception e) { Debug.LogException(e); }
            yield return null; // a scene load happens here
            yield return null;
            for (var t = 0f; t < HoldTime; t += Time.unscaledDeltaTime) yield return null;

            // 3. burst out: the flash fades, the crystal blooms past the edges, flakes scatter
            for (var t = 0f; t < OutroTime; t += Time.unscaledDeltaTime)
            {
                var p = Mathf.Clamp01(t / OutroTime);
                var ease = 1f - (1f - p) * (1f - p);
                _flash.color = new Color(0.92f, 0.98f, 1f, 1f - Mathf.Clamp01(p * 2.5f));
                _veil.color = new Color(0.03f, 0.08f, 0.2f, 1f - ease);
                var crystalScale = diag / 300f * (1f + 0.6f * ease);
                _crystal.rectTransform.localScale = new Vector3(crystalScale, crystalScale, 1f);
                _crystal.rectTransform.localRotation = Quaternion.Euler(0f, 0f, -720f - 140f * ease);
                _crystal.color = new Color(1f, 1f, 1f, 1f - ease);

                var ringScale = Mathf.Lerp(0.5f, diag / 200f, ease);
                _ring.rectTransform.localScale = new Vector3(ringScale, ringScale, 1f);
                _ring.color = new Color(0.75f, 0.93f, 1f, 0.9f * (1f - p));

                foreach (var f in _flakes)
                {
                    f.Rect.anchoredPosition = new Vector2(Mathf.Cos(f.Angle), Mathf.Sin(f.Angle)) * (f.Radius * ease);
                    f.Rect.localRotation = Quaternion.Euler(0f, 0f, f.Spin * (t + 1f));
                    var s = Mathf.Lerp(0.5f, 1.2f, ease);
                    f.Rect.localScale = new Vector3(s, s, 1f);
                    f.Image.color = new Color(0.9f, 0.97f, 1f, 1f - p);
                }
                yield return null;
            }

            _instance = null;
            Destroy(gameObject);
            try { done?.Invoke(); }
            catch (Exception e) { Debug.LogException(e); }
        }
    }
}
