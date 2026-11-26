using System.Collections;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.Tilemaps;

public sealed class MainSceneSmokeTest
{
    [UnityTest]
    public IEnumerator MainSceneRunsStartupProbe()
    {
        // 加载真实的场景资源，验证 Unity 能通过场景引用实例化组件并调用 Start。
        LogAssert.Expect(LogType.Log, "客户端启动检查：Main 场景脚本已运行。");
        yield return SceneManager.LoadSceneAsync("Assets/Scenes/Main.unity");
        yield return null;
        Assert.That(SceneManager.GetActiveScene().name, Is.EqualTo("Main"));
        var road = GameObject.Find("VillageRoad");
        Assert.That(road, Is.Not.Null, "村口道路应使用贴图瓦片");
        var terrain = road.GetComponent<Tilemap>();
        Assert.That(terrain.GetSprite(Vector3Int.zero).name, Is.EqualTo("Road"));
        var house = GameObject.Find("VillageHouse").GetComponent<SpriteRenderer>();
        Assert.That(house.sprite.name, Is.EqualTo("House"));
        var camera = Camera.main;
        float visibleHeight = 2 * camera.orthographicSize;
        var knight = Resources.Load<Sprite>("TinySwords/LocalKnight");
        Assert.That(knight.bounds.size.y / visibleHeight, Is.InRange(0.14f, 0.17f),
            "骑士精灵应占约六分之一屏高，避免在村口道路上缩成小点");
        Assert.That(house.bounds.size.y / knight.bounds.size.y, Is.InRange(2.4f, 2.8f),
            "主屋仍比骑士高，但不应过度压缩人物的视觉比例");
        LogAssert.NoUnexpectedReceived();
    }
}
