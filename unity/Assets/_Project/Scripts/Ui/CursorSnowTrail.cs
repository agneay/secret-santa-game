using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Moving the cursor (or dragging a finger) shakes loose snowflakes that drift down.</summary>
    public sealed class CursorSnowTrail : MonoBehaviour
    {
        [Tooltip("Canvas units of cursor travel per flake.")] public float spacing = 24f;
        public int maxFlakes = 110;
        public int clickBurst = 9;

        RectTransform _layer;
        Camera _camera;
        Vector2 _last, _velocity;
        bool _hasLast;
        float _travel;
        int _alive;

        void Start()
        {
            _layer = IceFx.Layer(transform, "CursorSnow");
            _layer.SetAsLastSibling();
            var canvas = GetComponent<Canvas>();
            _camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
        }

        void Update()
        {
            if (_layer == null) return;
            var on = UserPrefs.CursorSnow; // Account panel switch
            if (_layer.gameObject.activeSelf != on) _layer.gameObject.SetActive(on);
            if (!on)
            {
                _hasLast = false;
                return;
            }
            Vector2 screen = Input.mousePosition;
            var onScreen = Application.isFocused && screen.x >= 0 && screen.y >= 0 && screen.x <= Screen.width && screen.y <= Screen.height;
            if (!onScreen || !RectTransformUtility.ScreenPointToLocalPointInRectangle(_layer, screen, _camera, out var local))
            {
                _hasLast = false;
                return;
            }

            var dt = Mathf.Max(Time.unscaledDeltaTime, 1e-4f);
            if (_hasLast)
            {
                var delta = local - _last;
                _velocity = Vector2.Lerp(_velocity, delta / dt, 0.35f);
                _travel += delta.magnitude;
                var steps = 0;
                while (_travel >= spacing && steps++ < 6)
                {
                    _travel -= spacing;
                    Spawn(Vector2.Lerp(_last, local, Random.value), _velocity * 0.12f);
                }
            }
            if (Input.GetMouseButtonDown(0))
                for (var i = 0; i < clickBurst; i++)
                    Spawn(local, Random.insideUnitCircle * 140f + Vector2.up * 90f);

            _last = local;
            _hasLast = true;
        }

        void Spawn(Vector2 at, Vector2 push)
        {
            if (_alive >= maxFlakes) return;
            var crystal = Random.value < 0.7f;
            var size = crystal ? Random.Range(12f, 24f) : Random.Range(6f, 12f);
            var image = IceFx.NewImage(_layer, crystal ? WinterSprites.Snowflake : WinterSprites.SoftDot);
            image.rectTransform.sizeDelta = new Vector2(size, size);
            image.rectTransform.anchoredPosition = at + Random.insideUnitCircle * 8f;
            image.color = new Color(0.93f, 0.98f, 1f, 0.95f);
            var flake = image.gameObject.AddComponent<DriftingFlake>();
            flake.Init(Vector2.ClampMagnitude(push, 160f) + new Vector2(Random.Range(-25f, 25f), Random.Range(0f, 45f)), size, () => _alive--);
            _alive++;
        }

        /// <summary>A loose flake: pops, slows, then flutters down; settles on snow caps.</summary>
        sealed class DriftingFlake : MonoBehaviour
        {
            Vector2 _vel;
            float _age, _life, _size, _terminal, _phase, _spin, _swayAmp;
            System.Action _onDone;
            RectTransform _rect;
            Image _image;

            public void Init(Vector2 vel, float size, System.Action onDone)
            {
                _vel = vel; _size = size; _onDone = onDone;
                _life = Random.Range(3f, 4.6f);
                _terminal = Random.Range(60f, 105f);
                _phase = Random.value * 10f;
                _spin = Random.Range(-120f, 120f);
                _swayAmp = Random.Range(18f, 40f);
                _rect = (RectTransform)transform;
                _image = GetComponent<Image>();
            }

            void Update()
            {
                var dt = Time.unscaledDeltaTime;
                _age += dt;
                _vel.x = Mathf.Lerp(_vel.x, SnowfallUi.Wind, 1f - Mathf.Exp(-1.6f * dt));
                _vel.y = Mathf.MoveTowards(_vel.y, -_terminal, 170f * dt);
                var sway = Mathf.Sin(_age * 2.4f + _phase) * _swayAmp;
                _rect.anchoredPosition += new Vector2(_vel.x + sway, _vel.y) * dt;
                _rect.Rotate(0, 0, _spin * dt);

                var a = Mathf.Min(1f, _age / 0.12f) * Mathf.Clamp01((_life - _age) / 1f);
                var c = _image.color; c.a = 0.95f * a; _image.color = c;
                _rect.localScale = Vector3.one * Mathf.Lerp(0.4f, 1f, Mathf.Min(1f, _age / 0.18f));

                var landed = _age > 0.25f && IceFx.LandOnSnow(_rect.position, _size * 0.3f);
                if (landed || _age >= _life) Destroy(gameObject);
            }

            void OnDestroy() => _onDone?.Invoke();
        }
    }
}
