using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>Scales a centred panel down so it always fits its parent (with a margin) on short or narrow screens.</summary>
    [RequireComponent(typeof(RectTransform))]
    public sealed class PanelFit : MonoBehaviour
    {
        public float margin = 40f;

        void LateUpdate()
        {
            var rt = (RectTransform)transform;
            var parent = rt.parent as RectTransform;
            if (parent == null) return;
            var size = rt.rect.size;
            var room = parent.rect.size - new Vector2(margin * 2f, margin * 2f);
            if (size.x <= 0f || size.y <= 0f) return;
            var s = Mathf.Min(1f, room.x / size.x, room.y / size.y);
            // PopIn animates the scale while it runs; only take over once it's done
            var pop = GetComponent<PopIn>();
            if (pop != null && pop.enabled) return;
            rt.localScale = new Vector3(s, s, 1f);
        }
    }
}
