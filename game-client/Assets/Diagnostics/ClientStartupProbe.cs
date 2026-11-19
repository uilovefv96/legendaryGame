using UnityEngine;

/// <summary>
/// 验证 Unity 场景中的脚本组件能够启动。
/// 当前只输出日志，不连接服务端，也不修改场景状态。
/// </summary>
public sealed class ClientStartupProbe : MonoBehaviour
{
    // 对于启用且所在对象处于活动状态的组件，
    // Unity 会在首次 Update 前调用 Start，同一个实例只执行一次。
    // 这里由 Unity 调用，不需要我们手动调用或 new 这个组件。
    private void Start()
    {
        // 传入 this，让控制台日志关联到当前组件，方便定位所属场景对象。
        Debug.Log("客户端启动检查：Main 场景脚本已运行。", this);
    }
}
