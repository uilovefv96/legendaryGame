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
        Assert.That(GameObject.Find("VillageHouse").GetComponent<SpriteRenderer>().sprite.name,
            Is.EqualTo("House"));
        LogAssert.NoUnexpectedReceived();
    }
}
