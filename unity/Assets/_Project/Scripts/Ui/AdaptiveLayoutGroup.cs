using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// A layout group that lays children out in a row while it is wide enough, and stacks them in
    /// a column below <see cref="stackBelowWidth"/>. One component instead of two, so rows of
    /// buttons and side-by-side cards reflow on phones instead of squashing or overlapping.
    /// </summary>
    [AddComponentMenu("Layout/Secret Santa Adaptive Layout Group")]
    public sealed class AdaptiveLayoutGroup : HorizontalOrVerticalLayoutGroup
    {
        [Tooltip("Below this width (canvas units) the children stack vertically.")]
        public float stackBelowWidth = 700f;
        [Tooltip("Stack whatever the width (for testing).")]
        public bool alwaysStack;

        bool _stacked;

        public bool IsStacked => _stacked;

        bool Decide()
        {
            var w = rectTransform.rect.width;
            // a little hysteresis so a width right at the threshold doesn't flicker
            if (alwaysStack) _stacked = true;
            else if (w > 0f) _stacked = _stacked ? w < stackBelowWidth + 8f : w < stackBelowWidth;
            return _stacked;
        }

        public override void CalculateLayoutInputHorizontal()
        {
            base.CalculateLayoutInputHorizontal();
            CalcAlongAxis(0, Decide());
        }

        public override void CalculateLayoutInputVertical() => CalcAlongAxis(1, _stacked);
        public override void SetLayoutHorizontal() => SetChildrenAlongAxis(0, _stacked);
        public override void SetLayoutVertical() => SetChildrenAlongAxis(1, _stacked);

        protected override void OnRectTransformDimensionsChange()
        {
            base.OnRectTransformDimensionsChange();
            var before = _stacked;
            if (isActiveAndEnabled && Decide() != before) SetDirty();
        }
    }
}
