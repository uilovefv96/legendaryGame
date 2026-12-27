import { hunyuanCandidates, hunyuanFailedTasks } from '../../data/hunyuanCandidates';
import '../../styles/candidateLab.css';

const statusLabel: Record<string, string> = {
  参考: '仅作参考',
  需拆分: '需拆分 / 减面',
  失败: '生成失败',
};

export function CandidateLab() {
  return (
    <main className="candidate-lab">
      <header className="candidate-lab__header">
        <div>
          <small>江湖录　/　资产审查　/　混元试制</small>
          <h1>候选资产审查台</h1>
          <p>四个网页结果已归档。这里检查用途和结构，不把原始高模加载进正式场景。</p>
        </div>
        <nav>
          <a href="?preview=asset-lab&rev=v5">青衫剑客 V5</a>
          <a href="?preview=asset-lab&focus=motion">共享剑法</a>
          <a href="?preview=a01&art=props&hero=qingshan&rev=v5">古城门试走</a>
        </nav>
      </header>

      <section className="candidate-lab__notice" aria-label="资产边界">
        <strong>接入边界</strong>
        <span>源 GLB 在独立资产库中保存；只有经过拆分、减面、贴图压缩、挂点校准和视觉验收的副本，才可以进入 public/assets。</span>
      </section>

      <section className="candidate-grid" aria-label="混元候选列表">
        {hunyuanCandidates.map(candidate => (
          <article className="candidate-card" key={candidate.id} data-status={candidate.status}>
            <div className="candidate-card__image">
              <img src={candidate.thumbnail} alt={`${candidate.title}缩略图`} />
              <span className="candidate-card__status">{statusLabel[candidate.status]}</span>
            </div>
            <div className="candidate-card__body">
              <small>{candidate.category}</small>
              <h2>{candidate.title}</h2>
              <p>{candidate.result}</p>
              {candidate.stats && (
                <dl className="candidate-stats">
                  <div><dt>原包</dt><dd>{candidate.stats.file}</dd></div>
                  <div><dt>面数</dt><dd>{candidate.stats.triangles}</dd></div>
                  <div><dt>网格</dt><dd>{candidate.stats.meshes}</dd></div>
                </dl>
              )}
              <ul>{candidate.checks.map(check => <li key={check}>{check}</li>)}</ul>
              <p className="candidate-card__next"><b>下一步：</b>{candidate.next}</p>
              <footer>{candidate.source}</footer>
            </div>
          </article>
        ))}
      </section>

      <section className="candidate-failures" aria-label="失败任务">
        <div><small>本轮未成功项目</small><h2>失败与回退</h2></div>
        {hunyuanFailedTasks.map(task => <article key={task.id}><b>{task.title}</b><span>{task.reason}</span></article>)}
      </section>
    </main>
  );
}
