import { useEffect } from "react";
import "./public-document.css";
import "./open-source.css";

export function OpenSourcePage() {
  useEffect(() => {
    document.title = "开源情况 | BUAA ClassHopper";
  }, []);

  return (
    <main className="public-document-page open-source-page">
      <article className="public-document open-source-content">
        <h1>开源情况</h1>
        <p className="open-source-intro">
          BUAA ClassHopper 由 Android 应用、网页端和配套 API 服务组成，源码分别维护。
        </p>
        <dl className="open-source-repositories">
          <div>
            <dt>安卓端仓库</dt>
            <dd className="open-source-description">面向北航学生的安卓 APP，支持一键签到。</dd>
            <dd className="open-source-action">
              <span className="open-source-status">暂未公开，敬请期待</span>
            </dd>
          </div>
          <div>
            <dt>后端仓库</dt>
            <dd className="open-source-description">为应用提供预约签到、网页端授权、版本管理等功能。</dd>
            <dd className="open-source-action">
              <a href="https://github.com/AidanRao/api-platform">
                GitHub · api-platform
                <span aria-hidden="true">↗</span>
              </a>
            </dd>
          </div>
          <div>
            <dt>网页端仓库</dt>
            <dd className="open-source-description">在网页端提供课程签到功能。</dd>
            <dd className="open-source-action">
              <a href="https://github.com/AidanRao/BUAA-ClassHopper-Web">
                GitHub · BUAA-ClassHopper-Web
                <span aria-hidden="true">↗</span>
              </a>
            </dd>
          </div>
        </dl>
      </article>
    </main>
  );
}
