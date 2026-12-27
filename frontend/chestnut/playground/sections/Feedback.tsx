import { useState } from 'react';
import { Button, ConfirmModal, Drawer, Dropdown, EmptyState, ErrorState, Modal, Popconfirm, toast, confirm } from 'chestnut';
import { Demo, Row } from './shared';

export function Feedback() {
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="space-y-6">
      <Demo title="toast · 命令式全局提示（组件树之外可直接调用）">
        <Row>
          <Button variant="primary" onClick={() => toast.success('保存成功')}>
            success
          </Button>
          <Button onClick={() => toast.info('已复制到剪贴板', { key: 'copy' })}>info（同 key 去重）</Button>
          <Button onClick={() => toast.warning('配额即将用尽')}>warning</Button>
          <Button variant="danger" onClick={() => toast.error('B0521 大屏未发布，无法预览')}>
            error（带业务错误码）
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.info('常驻提示，需手动关闭', { duration: 0 })}
          >
            常驻提示
          </Button>
        </Row>
      </Demo>

      <Demo title="Popconfirm · 气泡确认框（行内轻量就近确认，避免居中弹窗打断）">
        <Row>
          <Popconfirm
            title="确定要删除该成员吗？"
            description="删除后将收回其全部资源访问权限，操作不可撤回。"
            onConfirm={async () => {
              await new Promise((r) => setTimeout(r, 600));
              toast.success('成员已删除');
            }}
          >
            <Button variant="danger">删除成员（气泡确认 + 异步 loading）</Button>
          </Popconfirm>

          <Popconfirm
            title="确定要重置密钥吗？"
            danger={false}
            confirmText="重置"
            onConfirm={() => toast.info('API 密钥已刷新')}
          >
            <Button>重置密钥（普通提醒）</Button>
          </Popconfirm>
        </Row>
      </Demo>

      <Demo title="confirm / ConfirmModal · 二次确认">
        <Row>
          <Button
            variant="danger"
            onClick={async () => {
              const ok = await confirm({ title: '删除数据源', content: '删除后引用该数据源的大屏将无法取数，且不可恢复。', danger: true });
              if (ok) toast.success('已删除');
            }}
          >
            命令式 confirm（危险）
          </Button>
          <Button onClick={() => void confirm({ title: '重新拉取数据', content: '将清空当前缓存并重新执行查询。' })}>命令式 confirm</Button>
          <Button onClick={() => setConfirmOpen(true)}>受控 ConfirmModal</Button>
        </Row>
        <ConfirmModal
          open={confirmOpen}
          danger
          title="下线大屏"
          content="下线后已分享的链接立即失效，确定继续吗？"
          onClose={() => setConfirmOpen(false)}
          onConfirm={async () => {
            await new Promise((r) => setTimeout(r, 600));
            toast.success('已下线');
          }}
        />
      </Demo>

      <Demo title="Modal / Drawer · 弹层与抽屉">
        <Row>
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            打开 Modal（表单 md）
          </Button>
          <Button onClick={() => setDrawerOpen(true)}>打开 Drawer（480px）</Button>
        </Row>
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title="新建数据集"
          width="md"
          footer={
            <>
              <Button onClick={() => setModalOpen(false)}>取消</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setModalOpen(false);
                  toast.success('数据集已创建');
                }}
              >
                确定
              </Button>
            </>
          }
        >
          <div className="space-y-4 text-13 text-ink-2">
            <p>这是一个常规表单弹窗。表单弹窗建议保持 maskClosable=false 的默认语义，避免误触丢输入。</p>
            <p className="text-ink-3">Esc 关闭、遮罩点击关闭、焦点圈定均已内置。</p>
          </div>
        </Modal>
        <Drawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title="数据源详情"
          description="只读展示连接信息，口令恒为掩码。"
          footer={
            <>
              <Button onClick={() => setDrawerOpen(false)}>关闭</Button>
              <Button variant="primary" onClick={() => setDrawerOpen(false)}>
                应用
              </Button>
            </>
          }
        >
          <div className="text-13 text-ink-2">抽屉内容区，从右侧滑出。</div>
        </Drawer>
      </Demo>

      <Demo title="Dropdown · 菜单（Portal 挂载，防截断）">
        <Dropdown
          align="left"
          trigger={<Button iconEnd="chevron-down">行操作</Button>}
          items={[
            { key: 'edit', label: '编辑', icon: 'edit', onSelect: () => toast.info('编辑') },
            { key: 'copy', label: '复制', icon: 'copy', onSelect: () => toast.info('已复制') },
            { key: 'd', divider: true },
            { key: 'del', label: '删除', icon: 'trash', danger: true, onSelect: () => toast.warning('已删除') },
          ]}
        />
      </Demo>

      <Demo title="EmptyState / ErrorState · 空态与错误态">
        <Row className="items-stretch">
          <div className="flex-1 rounded-lg border border-line">
            <EmptyState title="暂无大屏" description="创建第一块大屏，开始数据可视化之旅。" action={<Button variant="primary" size="sm" icon="plus">新建大屏</Button>} />
          </div>
          <div className="flex-1 rounded-lg border border-line">
            <ErrorState description="连接超时，请检查网络或稍后重试。" onRetry={() => toast.info('正在重试…')} />
          </div>
        </Row>
      </Demo>
    </div>
  );
}
