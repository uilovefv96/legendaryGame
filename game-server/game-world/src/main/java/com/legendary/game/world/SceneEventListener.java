package com.legendary.game.world;

/**
 * 场景事件的唯一出口。
 *
 * <p>监听器通常由启动层注入网络广播适配器。监听器运行在 scene-tick 线程，因此实现
 * 只能做轻量的事件转发，不能在这里执行数据库或远程服务调用。</p>
 */
@FunctionalInterface
public interface SceneEventListener {
    void onSceneEvent(SceneEvent event);
}
