"""地图与角色管线共用的 Cycles 设备选择；仅影响当前 Blender 进程。"""
import os


_GPU_BACKENDS = ("OPTIX", "CUDA", "HIP")


def configure_cycles(scene):
    """仅配置 Cycles 场景；显式指定不可用的后端时报告原因并回退 CPU。"""
    if scene.render.engine != "CYCLES":
        return
    import bpy

    requested = os.getenv("BLENDER_CYCLES_DEVICE", "").strip().upper() or "AUTO"
    if requested not in (*_GPU_BACKENDS, "AUTO", "CPU"):
        raise ValueError(f"未知 BLENDER_CYCLES_DEVICE: {requested}")
    candidates = _GPU_BACKENDS if requested == "AUTO" else (requested,)
    prefs = bpy.context.preferences.addons["cycles"].preferences
    scene.cycles.device = "CPU"
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    for backend in candidates:
        if backend == "CPU":
            break
        try:
            prefs.compute_device_type = backend
            devices = prefs.get_devices_for_type(backend)
        except (TypeError, ValueError, RuntimeError) as exc:
            print(f"[Cycles] {backend} 不可用: {exc}")
            continue
        # 全局 preferences.devices 可能含有旧显卡记录；仅信任本轮枚举的同后端设备。
        names = [d.name for d in devices if d.type == backend]
        if not names:
            continue
        for device in devices:
            device.use = device.type == backend
        scene.cycles.device = "GPU"
        if backend == "OPTIX":
            try:
                scene.cycles.denoiser = "OPTIX"
            except (TypeError, ValueError):
                pass  # 不支持 OptiX 降噪时保留 OpenImageDenoise。
        print(f"[Cycles] {backend}: {', '.join(names)}")
        return
    print("[Cycles] CPU" if requested == "CPU" else f"[Cycles] {requested} 无可用 GPU，回退 CPU")
