using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Hides a piece of UI (and frees its layout space) when its parent is narrower than a width.</summary>
    public sealed class ShowAboveWidth : MonoBehaviour
    {
        public float minParentWidth = 1200f;

        CanvasGroup _group;
        LayoutElement _layout;

        void Awake()
        {
            _group = GetComponent<CanvasGroup>();
            if (_group == null) _group = gameObject.AddComponent<CanvasGroup>();
            _layout = GetComponent<LayoutElement>();
            if (_layout == null) _layout = gameObject.AddComponent<LayoutElement>();
        }

        void LateUpdate()
        {
            var parent = transform.parent as RectTransform;
            if (parent == null) return;
            var show = parent.rect.width >= minParentWidth;
            if (_layout.ignoreLayout == !show) return;
            _layout.ignoreLayout = !show;
            _group.alpha = show ? 1f : 0f;
            _group.blocksRaycasts = show;
            LayoutRebuilder.MarkLayoutForRebuild(parent);
        }
    }
}
