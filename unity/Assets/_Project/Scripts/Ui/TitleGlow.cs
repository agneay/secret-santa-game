using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Gold title treatment: vertical gradient plus a soft glow halo that breathes.</summary>
    [RequireComponent(typeof(Text))]
    public sealed class TitleGlow : MonoBehaviour
    {
        Outline _halo;

        void Awake()
        {
            var g = GetComponent<UiGradient>();
            if (g == null) g = gameObject.AddComponent<UiGradient>();
            g.Set(new Color(1f, 0.95f, 0.72f), new Color(1f, 0.68f, 0.24f));
            _halo = gameObject.AddComponent<Outline>();
            _halo.useGraphicAlpha = true;
            var shadow = gameObject.AddComponent<Shadow>();
            shadow.effectColor = new Color(0.02f, 0.03f, 0.1f, 0.55f);
            shadow.effectDistance = new Vector2(0f, -4f);
        }

        void Update()
        {
            var a = 0.16f + 0.1f * Mathf.Sin(Time.unscaledTime * 1.6f);
            _halo.effectColor = new Color(1f, 0.78f, 0.35f, a);
            _halo.effectDistance = new Vector2(2.5f, -2.5f);
        }
    }
}
