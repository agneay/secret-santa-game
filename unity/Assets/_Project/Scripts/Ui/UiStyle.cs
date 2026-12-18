using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    public enum ButtonLook
    {
        Gold,       // main call to action: warm gold with dark text
        Berry,      // festive red
        Pine,       // evergreen
        Ice,        // cool blue
        Glass,      // quiet frosted button
        Danger      // muted red for leaving / signing out
    }
}
