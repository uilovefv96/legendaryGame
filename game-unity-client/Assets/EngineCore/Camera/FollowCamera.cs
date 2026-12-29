using UnityEngine;
using UnityEngine.InputSystem;

namespace EngineCore
{
    [RequireComponent(typeof(Camera))]
    public sealed class FollowCamera : MonoBehaviour
    {
        public const int EnvironmentLayer = 26;
        const int Mask = 1 << EnvironmentLayer;
        public Transform target;
        public float aimHeight, distance = 20;
        public bool airborne;
        public bool mounted;
        public bool gliding;
        public bool Classic { get; private set; }
        public float Arm { get; private set; }
        Camera lens;
        Vector3 focus;
        float shake, yaw, pitch, zoom, air, mountBlend, glideBlend, blend, classicYaw, classicPitch;
        bool dragging;
        Vector2 previous;

        public void Orbit(float heading, float elevation, float length)
        {
            yaw = heading;
            pitch = Mathf.Clamp(elevation, -12, 58);
            zoom = Mathf.Clamp(length, 1.8f, 9.5f);
        }

        public void EnableOrbit(float heading, float elevation)
        {
            classicYaw = heading;
            classicPitch = elevation;
            lens = GetComponent<Camera>();
            lens.nearClipPlane = .07f;
            lens.farClipPlane = 440;
            lens.orthographic = false;
            Orbit(82, 10, 4.3f);
            Arm = zoom;
            focus = target.position;
        }

        public void Toggle() => Classic = !Classic;
        public void Shake(float amplitude) => shake = Mathf.Max(shake, amplitude);

        void Update()
        {
            if (!lens) return;
            if (Keyboard.current?.vKey.wasPressedThisFrame == true) Toggle();
            var mouse = Mouse.current;
            if (Classic || mouse == null) { dragging = false; return; }
            var point = mouse.position.ReadValue();
            if (mouse.rightButton.isPressed && dragging)
            {
                var delta = (point - previous) * (180f / Mathf.Max(1, Screen.height));
                Orbit(yaw + delta.x, pitch - delta.y, zoom);
            }
            previous = point;
            dragging = mouse.rightButton.isPressed;
            float scroll = mouse.scroll.ReadValue().y;
            if (scroll != 0) Orbit(yaw, pitch, zoom * Mathf.Exp(-Mathf.Sign(scroll) * .115f));
        }

        void LateUpdate()
        {
            if (!target) return;
            float dt = Time.unscaledDeltaTime;
            shake = Mathf.MoveTowards(shake, 0, dt * .45f);
            var jitter = (Vector3)(Random.insideUnitCircle * shake);
            if (!lens) // 摄影棚与旧验收脚本保留各自的镜位。
            {
                focus = Vector3.Lerp(focus, target.position, 1 - Mathf.Exp(-12 * dt));
                transform.position = focus + Vector3.up * aimHeight - transform.forward * distance + transform.rotation * jitter;
                return;
            }
            air = Mathf.Lerp(air, airborne ? 1 : 0, 1 - Mathf.Exp(-6 * dt));
            mountBlend = Mathf.Lerp(mountBlend, mounted ? 1 : 0, 1 - Mathf.Exp(-5.5f * dt));
            glideBlend = Mathf.Lerp(glideBlend, gliding ? 1 : 0, 1 - Mathf.Exp(-6 * dt));
            blend = Mathf.MoveTowards(blend, Classic ? 1 : 0, dt * 2.5f);
            float t = Mathf.SmoothStep(0, 1, blend);
            var rotation = Quaternion.Euler(Mathf.Lerp(pitch, classicPitch, t), Mathf.LerpAngle(yaw, classicYaw, t), 0);
            var pivot = target.position + Vector3.up * Mathf.Lerp(1.24f + air * .27f + mountBlend * .62f, aimHeight, t);
            var back = rotation * Vector3.back;
            float desired = zoom + air * 2f + mountBlend * 2.4f + glideBlend * .8f;
            Arm = Mathf.Lerp(Arm, desired, 1 - Mathf.Exp(-8 * dt));
            // 在阻尼之后限位，快速转身时也不能有一帧越过墙面。
            // 贴墙时初始球可能与墙体相交，缩小探测球后再扫，避免漏掉起点旁的障碍。
            float radius = Physics.CheckSphere(pivot, .24f, Mask, QueryTriggerInteraction.Ignore) ? .16f : .24f;
            if (Physics.SphereCast(pivot, radius, back, out var hit, Arm + .035f, Mask, QueryTriggerInteraction.Ignore))
                Arm = Mathf.Max(0, hit.distance - .035f);
            // 以焦点处的可见半高做推拉变焦，正交切换时人物大小连续。
            float fov = 50 + 10 * air + mountBlend * 5.5f + glideBlend * 3.5f;
            float length = Mathf.Lerp(Arm, distance, t);
            float half = Mathf.Lerp(Arm * Mathf.Tan(fov * Mathf.Deg2Rad * .5f), lens.orthographicSize, t);
            lens.orthographic = blend >= 1;
            lens.fieldOfView = length < .01f ? fov : 2 * Mathf.Atan(half / length) * Mathf.Rad2Deg;
            transform.SetPositionAndRotation(pivot + back * length + rotation * jitter, rotation);
        }
    }
}
