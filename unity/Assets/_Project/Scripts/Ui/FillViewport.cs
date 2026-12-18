using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// For the content of a vertical ScrollRect: as tall as the viewport when everything fits
    /// (so cards can fill the screen), taller and scrollable when it doesn't.
    /// </summary>
    public sealed class FillViewport : UIBehaviour, ILayoutSelfController
    {
        public RectTransform viewport;

        RectTransform Rect => (RectTransform)transform;

        public void SetLayoutHorizontal() { }

        public void SetLayoutVertical()
        {
            if (viewport == null) return;
            var preferred = LayoutUtility.GetPreferredHeight(Rect);
            var h = Mathf.Max(viewport.rect.height, preferred);
            Rect.SetSizeWithCurrentAnchors(RectTransform.Axis.Vertical, h);
        }

        void LateUpdate()
        {
            // the viewport can change size without telling us (window resize, rotation)
            if (viewport == null) return;
            var want = Mathf.Max(viewport.rect.height, LayoutUtility.GetPreferredHeight(Rect));
            if (Mathf.Abs(Rect.rect.height - want) > 0.5f) LayoutRebuilder.MarkLayoutForRebuild(Rect);
        }
    }
}
