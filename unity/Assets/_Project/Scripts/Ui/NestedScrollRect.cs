using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// A ScrollRect inside another one (a list on a scrolling page). The mouse wheel and drags scroll
    /// this list while it can; at its top or bottom, or when its content already fits, they go on to
    /// the page, so the page never gets "stuck" under the pointer.
    /// </summary>
    public sealed class NestedScrollRect : ScrollRect
    {
        ScrollRect _parent;
        bool _routeToParent;

        ScrollRect Parent
        {
            get
            {
                if (_parent == null && transform.parent != null)
                    _parent = transform.parent.GetComponentInParent<ScrollRect>();
                return _parent;
            }
        }

        bool CanScroll(float deltaY)
        {
            if (content == null || viewport == null) return false;
            var room = content.rect.height - viewport.rect.height;
            if (room <= 1f) return false;
            // wheel/drag up (positive y) moves towards the top: blocked when already at the top
            if (deltaY > 0f) return verticalNormalizedPosition < 0.999f;
            if (deltaY < 0f) return verticalNormalizedPosition > 0.001f;
            return true;
        }

        public override void OnScroll(PointerEventData data)
        {
            if (Parent != null && !CanScroll(data.scrollDelta.y)) Parent.OnScroll(data);
            else base.OnScroll(data);
        }

        public override void OnInitializePotentialDrag(PointerEventData data)
        {
            if (Parent != null) Parent.OnInitializePotentialDrag(data);
            base.OnInitializePotentialDrag(data);
        }

        public override void OnBeginDrag(PointerEventData data)
        {
            // decide once per gesture: dragging down shows content above (positive delta)
            // finger moving down (delta.y < 0) pulls the content down, i.e. scrolls towards the top
            _routeToParent = Parent != null &&
                             (Mathf.Abs(data.delta.x) > Mathf.Abs(data.delta.y) || !CanScroll(-data.delta.y));
            if (_routeToParent) Parent.OnBeginDrag(data);
            else base.OnBeginDrag(data);
        }

        public override void OnDrag(PointerEventData data)
        {
            if (_routeToParent) Parent.OnDrag(data);
            else base.OnDrag(data);
        }

        public override void OnEndDrag(PointerEventData data)
        {
            if (_routeToParent) Parent.OnEndDrag(data);
            else base.OnEndDrag(data);
            _routeToParent = false;
        }
    }
}
