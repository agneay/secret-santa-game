using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Scales a bottom-corner widget (the music player) down on small canvases.</summary>
    public sealed class DockScaler : MonoBehaviour
    {
        public float fullSizeWidth = 1500f;
        public float minScale = 0.72f;

        void LateUpdate()
        {
            var canvas = transform.parent as RectTransform;
            if (canvas == null) return;
            var s = Mathf.Clamp(canvas.rect.width / fullSizeWidth, minScale, 1f);
            if (!Mathf.Approximately(transform.localScale.x, s)) transform.localScale = new Vector3(s, s, 1f);
        }
    }
}
