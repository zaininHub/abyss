// v2.1 建筑驱动转向：科技 = 解锁钥匙（52 项乘数科技的效果已全部迁移至建筑体系，见 balance.js buildingsV21）
// 本列表仅保留 6 把钥匙科技；旧档 S.tech 中的已研究科技 ID 保留为只读标记，不参与任何乘数计算
export const TECHS = [
  // v2.6.3 反馈①：click_up / click10 / mega_click / grand_click / crit_click / cps_crit / crit2 七把点击暴击钥匙随 B 分区一并移除
  {id:'offline1',col:1,cost:{rp:8,ep:5e4},name:'远程协作',desc:'解锁离线收益（自带 40% 离线效率基线）',req:[],autoTech:true}, // v5.1.8：离线升级已下线，只保留收益解锁
  // v2.5.3：req 由 ['click_up'] 改为 []（价格自成门槛，同 chaos_born 先例）——
  // 此前 RP 已解锁（≥8 RP）但未研究「点击强化」时专注优化灰置，玩家「10 RP 不能升级」困惑
  {id:'focus_opt',col:1,cost:{rp:8,ep:8e4},name:'专注优化',desc:'专注升级成本 -25%；解锁「专注心核」，效果可叠加',req:[],unlocks:{buildings:['focus_core']}},
  {id:'entropy_reduce',col:3,cost:{rp:75,ep:6e5},name:'熵减协议',desc:'矩阵腐化惩罚 -33%',req:[],unlocks:{buildings:[],purifiers:true}}, // v5.1.12：原写「解锁净化节点族」与实现不符（净化节点由裂隙+DM 开放；本科技实际是 corruptionPenalty 里 per/=1.5）
  // v4.3.2 反馈④：DM 1000→50——原口径基础 DM 上限恰 1000 且低 CPS 阶段封裂仅 ~6 DM/天（需 158 天），
  //   致 ch4「expeditionsDone>=8」星图链断（deep_space 是首次远征唯一钥匙）。50 DM ≈8 天可达，留余量跑远征。
  // v4.3.19 反馈⑦：minChapter:3——原 req:[] 且 techVisible 恒 true，第一章即整卡可见（用户反馈「不符合章节解锁」）。
  // v4.6.22 反馈②：3 → 4。星图（远征）的章节门是 4，本科技又是首次远征的唯一钥匙；
  //   摆在第 3 章等于「钥匙比门早一章」，玩家买完也没有入口可点。与门同章才有意义；
  //   仍不可取 5（ch5 条件 expeditionsDone>=8，锁 5 即死锁）。
  {id:'deep_space',col:4,cost:{rp:180,ep:8e5,dm:120},name:'深空探测',desc:'解锁第二路星际探索与深空殖民',req:[],minChapter:4,unlocks:{buildings:[],system:'expedition2'}}, // v4.6.24：DM 基价 15000→4500，门槛 50→120 补回 EP 负担量级
  // v4.6.22 反馈④：默认科技树补「自动研究」——AI 的两个进阶动作原先只有「自动购建」可达，
  //   「自动研究」只存在于秩序重构者线（line_order）的私有科技里，默认线永远开不出来。
  {id:'auto_tech',col:4,cost:{rp:480,ep:6e5},name:'自动研究',desc:'AI 助手新增「自动研究」开关',req:['ai_core'],minChapter:5,unlocks:{system:'ai'}}, // v4.8.9：RP 320→480（AI 自动化属高价值入口） // v5.1.12：删「每决策周期自动买最便宜的已解锁科技」——实现细节不该出现在卡面
  {id:'ai_core',col:4,cost:{rp:300,ep:3e5},name:'AI 管理核心',desc:'解锁 AI 助手',req:[],unlocks:{buildings:[],system:'ai'}}, // v4.8.9：RP 200→300（中期 RP 需求继续抬高）
  {id:'chaos_shield',col:2,cost:{rp:90,ep:4e5},name:'混沌护盾',desc:'解锁「护盾协议」：线程流失概率减半',req:[],unlocks:{system:'chaos_shield'}}, // v2.8.10：补齐第 6 把钥匙
];
