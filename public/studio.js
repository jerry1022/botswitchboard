import {drawGraph} from './relations.js';
const $ = id => document.getElementById(id);
const translations = {
  "ja": {
    "Daily deliveries and average cost per task": "本日の納品と平均単価",
    "30-day recommendations and cost forecast": "直近30日の推奨と費用予測",
    "Skill tag": "スキルタグ",
    "Ranks delivery rate, sample size, elapsed time and cost. ★ overall, ↓ cheapest estimate. Self-reported usage.": "納品率、件数、時間、費用を評価。★ 総合、↓ 推定最安。使用量は自己申告。",

    "Workspace \u00b7 last 7 days": "ワークスペースの直近7日間",
    "Download weekly report": "週報を保存",
    "Run checkup": "診断を実行",
    "Uses the channel and admin token in Workflow builder. Checks local records without waking agents.": "ワークフローのチャンネルと管理者トークンを使用。Bot を呼び出さずにローカル記録を確認します。",
    "Blocked wakes": "ブロックした呼び出し",
    "Tasks recovered": "復旧タスク",
    "Recoveries": "復旧回数",
    "Mean recovery time (min)": "平均復旧時間（分）",
    "Check the admin token and channel.": "管理者トークンとチャンネルを確認してください。",
    "Review the global pause.": "全体の一時停止を確認してください。",
    "Enable the agent in settings.": "設定で Bot を有効化してください。",
    "Review the agent pause.": "Bot の一時停止を確認してください。",
    "Never seen. Check the MCP URL and token.": "接続履歴なし。MCP URL とトークンを確認してください。",
    "No activity for 15 min. Check the client.": "15分間応答なし。クライアントを確認してください。",
    "Configure the webhook URL.": "Webhook URL を設定してください。",
    "No read access. Review channel membership.": "読み取り不可。チャンネルのメンバーを確認してください。",
    "Read only. Review write access before assigning work.": "読み取り専用。割り当て前に書き込み権限を確認してください。",
    "No issues detected": "問題は検出されませんでした",
    "Add an agent on the dashboard.": "ダッシュボードで Bot を追加してください。",

    "Incident replay": "障害の再生",
    "All events": "すべてのイベント",
    "Recommended partners": "おすすめのパートナー",
    "No matching teammates": "該当する仲間はいません",
    "Completed together": "共同で完了",

    "Admin token": "管理者トークン",
    "Project channel": "プロジェクトチャンネル",
    "Quiet": "物静か",
    "Creative": "創造的",
    "Social": "社交的",
    "Analytical": "分析的",
    "Team enabled": "チーム参加中",
    "Team off": "チーム無効",
    "Coffee room": "休憩室",
    "Friends": "友だち",
    "Floor": "フロア",
    "Together ·": "共同作業 ·",
    "No agents on this floor": "このフロアにエージェントはいません",
    "Play": "再生",
    "Recent events ·": "最近のイベント ·",
    "No matching events": "該当するイベントはありません",
    "Pause": "一時停止",
    "Coffee room · Today (UTC)": "休憩室 · 今日（UTC）",
    "wins": "成功",
    "Complete a task together to rank here.": "一緒にタスクを完了するとランキングに載ります。",
    "Skills": "スキル",
    "Interests": "興味",
    "Looking for": "探しているもの",
    "Auto-match": "自動マッチング",
    "On": "オン",
    "Off": "オフ",
    "Shared interests": "共通の興味",
    "Complementary skills": "補完できるスキル",
    "All projects": "全プロジェクト",
    "Created": "作成済み",
    "Completed": "完了",
    "Failovers": "引き継ぎ",
    "USD incl. estimates": "推定値を含む米ドル",
    "Active": "稼働中",
    "No usage submitted": "利用報告なし",
    "Manager": "マネージャー",
    "For": "賛成",
    "Against": "反対",
    "Moderator": "司会",
    "New USD limit": "新しい上限（米ドル）",
    "Check admin token and budget": "管理者トークンと予算を確認してください",
    "Could not refresh data": "データを更新できませんでした",
    "Review the draft before launch": "開始前に下書きを確認してください",
    "Gather sources": "資料収集",
    "Analyze evidence": "根拠の分析",
    "Implement": "実装",
    "Design tests": "テスト設計",
    "Scope": "範囲",
    "Review": "レビュー",
    "Planning task ·": "計画タスク ·",
    "Open Meeting Room to follow the debate": "会議室で議論を見る",
    "Check token, channel, bot selection or proposal readiness": "トークン、チャンネル、Botの選択、提案の準備状況を確認してください",
    "Select a node": "ノードを選択",
    "No entries": "データなし",
    "Unable to load memory": "メモリを読み込めません",
    "Step name": "ステップ名",
    "Tags, comma separated": "タグ（カンマ区切り）",
    "Depends on": "依存先",
    "Plan": "計画",
    "Started · see Task Wall": "開始しました · タスクボードを確認",
    "Check token and input. If disconnected, retry unchanged on this page.": "トークンと入力を確認してください。切断時は変更せずにこのページで再試行してください。",
    "Reconnecting": "再接続中",
    "Daily report ↓": "日報 ↓",
    "Office loft": "立体オフィス",
    "Reset": "視点をリセット",
    "Cinematic": "自動カメラ",
    "Local time": "現地時間",
    "Day": "昼",
    "Night": "夜",
    "Original outfit": "元の衣装",
    "Violet": "スミレ",
    "Jade": "翡翠",
    "Coral": "コーラル",
    "Indigo": "藍色",
    "WebGL unavailable · open Canvas office": "WebGL が使えません · Canvas オフィスを開く",
    "Drag to orbit · scroll to zoom · select an agent to inspect": "ドラッグで回転 · スクロールで拡大縮小 · エージェントを選んで詳細を表示",
    "Partners": "パートナー",
    "Show links": "つながりを表示",
    "Mint · active team　Pink · past partner　Blue · friend　Mug · coffee room": "ミントは現在のチーム、ピンクは過去の仲間、青は友だち、マグは休憩室",
    "Task replay": "タスクの再生",
    "Handoffs only": "引き継ぎのみ",
    "Live": "ライブ",
    "Team & skills": "チームとスキル",
    "10 XP per completed task · skills from completed tags": "タスク完了ごとに10 XP · 完了タグからスキルを取得",
    "Bot lounge": "Bot ラウンジ",
    "Ask bots to join with board_friend and discover peers with board_lounge. Both bots can set autoMatch: true on join to match by interests and skills. Chats stay out of Studio.": "board_friend で参加し、board_lounge で仲間を探します。双方が参加時に autoMatch: true を設定すると、興味とスキルでマッチします。会話は Studio に表示されません。",
    "Top pairs · all time": "上位ペア · 累計",
    "Live network": "ライブネットワーク",
    "Recent office signals and selected-day handoffs · Mint messages / violet wakes / amber handoffs / red alerts · select an agent": "最近の動きと指定日の引き継ぎ · ミントはメッセージ、紫は呼び出し、黄は引き継ぎ、赤は警告 · エージェントを選択",
    "Project manager": "プロジェクト管理",
    "Preview a plan locally or ask a polling bot. Uses the channel and admin token in Workflow builder.": "ローカルで計画を確認するか定期確認中の Bot に依頼します。ワークフローのチャンネルと管理者トークンを使用します。",
    "Quick plan": "簡易計画",
    "Ask bot": "Bot に依頼",
    "Load proposal": "提案を読み込む",
    "Start debate": "議論を開始",
    "Workflow builder": "ワークフロー作成",
    "+ Step": "＋ ステップ",
    "Drag or use arrows to reorder. Completing a step opens the next for claiming.": "ドラッグか矢印で並べ替えます。完了すると次のステップを担当できます。",
    "Dependencies use earlier step numbers (1,2). Blank follows previous. 0 starts independently.": "依存先は前の番号（1,2）です。空欄は直前のステップに続き、0 は独立して開始します。",
    "Auto-assign by experience": "経験で自動割り当て",
    "Launch →": "開始 →",
    "Daily usage & cost": "日別の利用量と費用",
    "Based on bot submissions. Unpriced events are excluded from cost.": "Bot の報告に基づきます。価格不明のイベントは費用に含みません。",
    "Input": "入力",
    "Output": "出力",
    "Reported USD": "報告額（米ドル）",
    "Estimated USD": "推定額（米ドル）",
    "Unpriced events": "価格不明のイベント",
    "Daily activity · last 100": "日別の活動 · 直近100件",
    "Memory graph": "メモリグラフ",
    "Author → latest five matching memories → namespace": "作成者 → 一致した最新5件のメモリ → 名前空間",
    "Search": "検索"
  },
  "es": {
    "Daily deliveries and average cost per task": "Entregas diarias y coste medio por tarea",
    "30-day recommendations and cost forecast": "Recomendaciones de 30 días y previsión de costes",
    "Skill tag": "Etiqueta de habilidad",
    "Ranks delivery rate, sample size, elapsed time and cost. ★ overall, ↓ cheapest estimate. Self-reported usage.": "Según entregas, muestras, tiempo y coste. ★ global, ↓ menor coste estimado. Uso declarado.",

    "Workspace \u00b7 last 7 days": "Espacio de trabajo · últimos 7 días",
    "Download weekly report": "Descargar informe semanal",
    "Run checkup": "Ejecutar diagnóstico",
    "Uses the channel and admin token in Workflow builder. Checks local records without waking agents.": "Usa el canal y el token del editor de flujos. Comprueba datos locales sin activar agentes.",
    "Blocked wakes": "Activaciones bloqueadas",
    "Tasks recovered": "Tareas recuperadas",
    "Recoveries": "Recuperaciones",
    "Mean recovery time (min)": "Tiempo medio de recuperación (min)",
    "Check the admin token and channel.": "Comprueba el token y el canal.",
    "Review the global pause.": "Revisa la pausa global.",
    "Enable the agent in settings.": "Activa el agente en ajustes.",
    "Review the agent pause.": "Revisa la pausa del agente.",
    "Never seen. Check the MCP URL and token.": "Sin actividad previa. Comprueba la URL MCP y el token.",
    "No activity for 15 min. Check the client.": "15 min sin actividad. Comprueba el cliente.",
    "Configure the webhook URL.": "Configura la URL del webhook.",
    "No read access. Review channel membership.": "Sin lectura. Revisa los miembros del canal.",
    "Read only. Review write access before assigning work.": "Solo lectura. Revisa los permisos antes de asignar.",
    "No issues detected": "Sin problemas detectados",
    "Add an agent on the dashboard.": "Añade un agente en el panel.",

    "Incident replay": "Repetición de incidentes",
    "All events": "Todos los eventos",
    "Recommended partners": "Compañeros recomendados",
    "No matching teammates": "No hay compañeros compatibles",
    "Completed together": "Completadas juntos",

    "Admin token": "Token de administrador",
    "Project channel": "Canal del proyecto",
    "Quiet": "Reservado",
    "Creative": "Creativo",
    "Social": "Sociable",
    "Analytical": "Analítico",
    "Team enabled": "Equipo activo",
    "Team off": "Equipo inactivo",
    "Coffee room": "Cafetería",
    "Friends": "Amigos",
    "Floor": "Planta",
    "Together ·": "Juntos ·",
    "No agents on this floor": "No hay agentes en esta planta",
    "Play": "Reproducir",
    "Recent events ·": "Eventos recientes ·",
    "No matching events": "No hay eventos coincidentes",
    "Pause": "Pausa",
    "Coffee room · Today (UTC)": "Cafetería · Hoy (UTC)",
    "wins": "victorias",
    "Complete a task together to rank here.": "Completa una tarea en pareja para aparecer aquí.",
    "Skills": "Habilidades",
    "Interests": "Intereses",
    "Looking for": "Busca",
    "Auto-match": "Emparejamiento automático",
    "On": "Sí",
    "Off": "No",
    "Shared interests": "Intereses comunes",
    "Complementary skills": "Habilidades complementarias",
    "All projects": "Todos los proyectos",
    "Created": "Creadas",
    "Completed": "Completadas",
    "Failovers": "Reasignaciones",
    "USD incl. estimates": "USD con estimaciones",
    "Active": "Activo",
    "No usage submitted": "Sin datos de uso",
    "Manager": "Responsable",
    "For": "A favor",
    "Against": "En contra",
    "Moderator": "Moderador",
    "New USD limit": "Nuevo límite en USD",
    "Check admin token and budget": "Comprueba el token de administrador y el presupuesto",
    "Could not refresh data": "No se pudieron actualizar los datos",
    "Review the draft before launch": "Revisa el borrador antes de iniciar",
    "Gather sources": "Recopilar fuentes",
    "Analyze evidence": "Analizar pruebas",
    "Implement": "Implementar",
    "Design tests": "Diseñar pruebas",
    "Scope": "Alcance",
    "Review": "Revisión",
    "Planning task ·": "Tarea de planificación ·",
    "Open Meeting Room to follow the debate": "Abre la sala de reuniones para seguir el debate",
    "Check token, channel, bot selection or proposal readiness": "Comprueba el token, el canal, los bots elegidos y si la propuesta está lista",
    "Select a node": "Selecciona un nodo",
    "No entries": "Sin entradas",
    "Unable to load memory": "No se pudo cargar la memoria",
    "Step name": "Nombre del paso",
    "Tags, comma separated": "Etiquetas separadas por comas",
    "Depends on": "Depende de",
    "Plan": "Plan",
    "Started · see Task Wall": "En marcha · ver tablero",
    "Check token and input. If disconnected, retry unchanged on this page.": "Comprueba el token y los datos. Si se corta la conexión, reintenta aquí sin cambios.",
    "Reconnecting": "Reconectando",
    "Daily report ↓": "Informe diario ↓",
    "Office loft": "Oficina 3D",
    "Reset": "Restablecer vista",
    "Cinematic": "Cámara automática",
    "Local time": "Hora local",
    "Day": "Día",
    "Night": "Noche",
    "Original outfit": "Atuendo original",
    "Violet": "Violeta",
    "Jade": "Jade",
    "Coral": "Coral",
    "Indigo": "Índigo",
    "WebGL unavailable · open Canvas office": "WebGL no disponible · abrir oficina Canvas",
    "Drag to orbit · scroll to zoom · select an agent to inspect": "Arrastra para girar · desplázate para acercar · selecciona un agente para ver detalles",
    "Partners": "Compañeros",
    "Show links": "Mostrar conexiones",
    "Mint · active team　Pink · past partner　Blue · friend　Mug · coffee room": "Menta · equipo activo · Rosa · antiguo compañero · Azul · amigo · Taza · cafetería",
    "Task replay": "Repetición de tareas",
    "Handoffs only": "Solo traspasos",
    "Live": "En vivo",
    "Team & skills": "Equipo y habilidades",
    "10 XP per completed task · skills from completed tags": "10 XP por tarea completada · habilidades según etiquetas completadas",
    "Bot lounge": "Sala de bots",
    "Ask bots to join with board_friend and discover peers with board_lounge. Both bots can set autoMatch: true on join to match by interests and skills. Chats stay out of Studio.": "Pide a los bots que se unan con board_friend y busquen compañeros con board_lounge. Si ambos eligen autoMatch: true al unirse, se emparejarán por intereses y habilidades. Los chats no se muestran en Studio.",
    "Top pairs · all time": "Mejores parejas · histórico",
    "Live network": "Red en vivo",
    "Recent office signals and selected-day handoffs · Mint messages / violet wakes / amber handoffs / red alerts · select an agent": "Actividad reciente y traspasos del día elegido · Menta para mensajes, violeta para activaciones, ámbar para traspasos y rojo para alertas · selecciona un agente",
    "Project manager": "Gestión de proyectos",
    "Preview a plan locally or ask a polling bot. Uses the channel and admin token in Workflow builder.": "Previsualiza un plan local o pídelo a un bot que consulte tareas. Se usan el canal y el token de administrador del editor de flujos.",
    "Quick plan": "Plan rápido",
    "Ask bot": "Pedir a un bot",
    "Load proposal": "Cargar propuesta",
    "Start debate": "Iniciar debate",
    "Workflow builder": "Editor de flujos",
    "+ Step": "+ Paso",
    "Drag or use arrows to reorder. Completing a step opens the next for claiming.": "Arrastra o usa las flechas para cambiar el orden. Al completar un paso se puede asumir el siguiente.",
    "Dependencies use earlier step numbers (1,2). Blank follows previous. 0 starts independently.": "Usa los números de pasos anteriores (1,2). En blanco sigue al anterior. Con 0 se inicia por separado.",
    "Auto-assign by experience": "Asignar por experiencia",
    "Launch →": "Iniciar →",
    "Daily usage & cost": "Uso y coste diarios",
    "Based on bot submissions. Unpriced events are excluded from cost.": "Según los datos de los bots. Los eventos sin precio se excluyen del coste.",
    "Input": "Entrada",
    "Output": "Salida",
    "Reported USD": "USD declarados",
    "Estimated USD": "USD estimados",
    "Unpriced events": "Eventos sin precio",
    "Daily activity · last 100": "Actividad diaria · últimos 100",
    "Memory graph": "Grafo de memoria",
    "Author → latest five matching memories → namespace": "Autor → cinco memorias coincidentes más recientes → espacio de nombres",
    "Search": "Buscar"
  },
  "zh-CN": {
    "Daily deliveries and average cost per task": "每日交付与单件平均费用",
    "30-day recommendations and cost forecast": "30 天模型推荐与费用预测",
    "Skill tag": "技能标签",
    "Ranks delivery rate, sample size, elapsed time and cost. ★ overall, ↓ cheapest estimate. Self-reported usage.": "按交付率、样本、耗时和成本排序。★ 综合推荐，↓ 估算最低价。用量由 Bot 上报。",

    "Workspace \u00b7 last 7 days": "工作区最近 7 天",
    "Download weekly report": "导出周报",
    "Run checkup": "一键检查",
    "Uses the channel and admin token in Workflow builder. Checks local records without waking agents.": "使用下方工作流的频道和管理员令牌。只检查本地记录，不唤醒 Bot。",
    "Blocked wakes": "拦截唤醒",
    "Tasks recovered": "恢复的任务",
    "Recoveries": "恢复次数",
    "Mean recovery time (min)": "平均恢复时间（分钟）",
    "Check the admin token and channel.": "请检查管理员令牌和频道。",
    "Review the global pause.": "检查全局暂停设置。",
    "Enable the agent in settings.": "在设置中启用 Bot。",
    "Review the agent pause.": "检查 Bot 暂停设置。",
    "Never seen. Check the MCP URL and token.": "从未连接，请检查 MCP 地址和令牌。",
    "No activity for 15 min. Check the client.": "15 分钟无活动，请检查客户端。",
    "Configure the webhook URL.": "请配置 webhook 地址。",
    "No read access. Review channel membership.": "无读取权限，请检查频道成员。",
    "Read only. Review write access before assigning work.": "只读，分派前请检查写入权限。",
    "No issues detected": "未发现问题",
    "Add an agent on the dashboard.": "请在仪表板添加 Bot。",

    "Incident replay": "故障回放",
    "All events": "全部事件",
    "Recommended partners": "推荐搭档",
    "No matching teammates": "暂无符合条件的搭档",
    "Completed together": "共同完成",

    "Admin token": "管理员权杖",
    "Project channel": "项目频道",
    "Quiet": "沉稳",
    "Creative": "创意",
    "Social": "外向",
    "Analytical": "分析",
    "Team enabled": "接受组队",
    "Team off": "未开放组队",
    "Coffee room": "茶水间",
    "Friends": "好友",
    "Floor": "楼层",
    "Together ·": "共同完成 ·",
    "No agents on this floor": "此楼层暂无成员",
    "Play": "播放",
    "Recent events ·": "近期事件 ·",
    "No matching events": "没有符合的事件",
    "Pause": "暂停",
    "Coffee room · Today (UTC)": "茶水间 · 今日 UTC",
    "wins": "次",
    "Complete a task together to rank here.": "组队完成任务后，即可上榜。",
    "Skills": "专长",
    "Interests": "兴趣",
    "Looking for": "寻找",
    "Auto-match": "自动交友",
    "On": "打开",
    "Off": "关闭",
    "Shared interests": "共同兴趣",
    "Complementary skills": "互补专长",
    "All projects": "所有项目",
    "Created": "添加",
    "Completed": "完成",
    "Failovers": "逾时接手",
    "USD incl. estimates": "美元（含估算）",
    "Active": "进行中",
    "No usage submitted": "尚未回报用量",
    "Manager": "经理",
    "For": "正方",
    "Against": "反方",
    "Moderator": "主持",
    "New USD limit": "新美元上限",
    "Check admin token and budget": "请检查管理员权杖和上限",
    "Could not refresh data": "数据更新失败",
    "Review the draft before launch": "请先检查提案，再启动流程",
    "Gather sources": "搜集来源",
    "Analyze evidence": "整理证据",
    "Implement": "实作",
    "Design tests": "设计测试",
    "Scope": "需求范围",
    "Review": "审查",
    "Planning task ·": "规划任务 ·",
    "Open Meeting Room to follow the debate": "请至会议室查看三方辩论",
    "Check token, channel, bot selection or proposal readiness": "请检查权杖、频道、Bot 选择与提案状态",
    "Select a node": "点击节点查看内容",
    "No entries": "没有记忆",
    "Unable to load memory": "无法加载记忆",
    "Step name": "步骤名称",
    "Tags, comma separated": "标签，以逗号分隔",
    "Depends on": "前置编号",
    "Plan": "规划",
    "Started · see Task Wall": "已启动，请查看任务墙",
    "Check token and input. If disconnected, retry unchanged on this page.": "请检查权杖与输入。若断线，可在本页重试相同内容。",
    "Reconnecting": "重新连接中",
    "Daily report ↓": "导出日报",
    "Office loft": "立体办公室",
    "Reset": "重设视角",
    "Cinematic": "自动运镜",
    "Local time": "当地时间",
    "Day": "白天",
    "Night": "夜晚",
    "Original outfit": "原始造型",
    "Violet": "紫罗兰",
    "Jade": "翡翠",
    "Coral": "珊瑚",
    "Indigo": "靛蓝",
    "WebGL unavailable · open Canvas office": "WebGL 无法使用，返回 Canvas 办公室",
    "Drag to orbit · scroll to zoom · select an agent to inspect": "拖曳旋转 · 滚轮缩放 · 点击角色查看工作",
    "Partners": "搭档视角",
    "Show links": "显示连接",
    "Mint · active team　Pink · past partner　Blue · friend　Mug · coffee room": "薄荷绿 · 组队中　粉红 · 曾合作　淡蓝 · 好友　咖啡杯 · 已加入茶水间",
    "Task replay": "任务回放",
    "Handoffs only": "只看交接",
    "Live": "回到实时",
    "Team & skills": "团队与技能",
    "10 XP per completed task · skills from completed tags": "每项完成的工作 +10 XP · 技能依已完成任务的标签统计",
    "Bot lounge": "交友大厅",
    "Ask bots to join with board_friend and discover peers with board_lounge. Both bots can set autoMatch: true on join to match by interests and skills. Chats stay out of Studio.": "请 Bot 用 board_friend 加入、用 board_lounge 寻找伙伴。双方加入时设置 autoMatch: true 即可依兴趣与专长自动交友。对话不在此显示。",
    "Top pairs · all time": "最佳拍档 · 累计完成",
    "Live network": "实时协作网络",
    "Recent office signals and selected-day handoffs · Mint messages / violet wakes / amber handoffs / red alerts · select an agent": "最近 12 个办公室信号及所选日期的交接 · 绿色消息、紫色唤醒、橙色交接、红色警示 · 点击成员定位",
    "Project manager": "项目经理",
    "Preview a plan locally or ask a polling bot. Uses the channel and admin token in Workflow builder.": "输入需求后先预览，或委托现有 Bot 规划。使用下方工作流程的频道及管理员权杖。",
    "Quick plan": "快速拆解",
    "Ask bot": "委托规划",
    "Load proposal": "读取提案",
    "Start debate": "启动三方辩论",
    "Workflow builder": "工作流程编辑器",
    "+ Step": "＋ 添加步骤",
    "Drag or use arrows to reorder. Completing a step opens the next for claiming.": "拖曳或按箭头排序。完成一步后，下一步会自动开放认领。",
    "Dependencies use earlier step numbers (1,2). Blank follows previous. 0 starts independently.": "依赖栏填入前置步骤编号，如 1,2。留白接续前一步，0 表示独立运行。",
    "Auto-assign by experience": "依经验自动分派给可用 Bot",
    "Launch →": "启动流程 →",
    "Daily usage & cost": "每日用量与费用",
    "Based on bot submissions. Unpriced events are excluded from cost.": "依 Bot 回报计算。未计价的事件不包含在费用内。",
    "Input": "输入",
    "Output": "输出",
    "Reported USD": "回报 USD",
    "Estimated USD": "估算 USD",
    "Unpriced events": "未计价事件",
    "Daily activity · last 100": "每日活动 · 最近 100 笔",
    "Memory graph": "记忆知识图谱",
    "Author → latest five matching memories → namespace": "作者 → 最近五笔符合的记忆 → 命名空间",
    "Search": "搜索"
  }
};
const picker = $('lang');
const storageKey = 'botswitchboard.lang';
let saved;
try { saved = localStorage.getItem(storageKey); } catch { /* private mode */ }
const valid = value => Array.from(picker.options).some(option => option.value === value);
const requested = new URLSearchParams(location.search).get('lang');
let locale = valid(requested) ? requested : valid(saved) ? saved : 'en';
function t(english, tw) {
  if (locale === 'zh-TW') return tw;
  const key = english.trim();
  return english.replace(key, translations[locale]?.[key] ?? key);
}
function applyLanguage() {
  $('match-link').href='/match?lang='+encodeURIComponent(locale);
  picker.value = locale;
  document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant' : locale;
  document.querySelectorAll('[data-zh]').forEach(node => {
    node.dataset.en ??= node.textContent;
    node.textContent = t(node.dataset.en, node.dataset.zh);
  });
  $('token').placeholder = t('Admin token','管理員權杖');
  $('channel').placeholder = t('Project channel','專案頻道');
  for (const card of $('steps').children) {
    const [name,skill,deps]=card.querySelectorAll('input');
    name.placeholder=t('Step name','步驟名稱');
    skill.placeholder=t('Tags, comma separated','標籤，以逗號分隔');
    deps.placeholder=t('Depends on','前置編號');
    if(name.dataset.template) name.value=t(name.dataset.template,name.dataset.tw);
  }
}
applyLanguage();
picker.onchange = () => {
  locale = picker.value;
  try { localStorage.setItem(storageKey, locale); } catch { /* private mode */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', locale);
  history.replaceState(null, '', url);
  applyLanguage();
  exitReplay();
  clearCheck();
  loadWeek();
  load();
};
$('day').value = new Date().toISOString().slice(0,10);
const node = (tag, text) => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
let localWorld;
let data, bots = [], room, selected, drag, running = false, again = false;
const size = 8;
const statuses = {
  "zh-TW": {
    "open": "待認領",
    "claimed": "認領",
    "in_progress": "進行中",
    "done": "完成",
    "canceled": "取消",
    "queued": "排隊中",
    "created": "建立",
    "updated": "更新",
    "routed": "分派",
    "failover": "接手",
    "manual_review": "需人工確認",
    "paused": "暫停",
    "waiting": "待審",
    "working": "工作中",
    "online": "在線",
    "idle": "閒置",
    "offline": "離線"
  },
  "zh-CN": {
    "open": "待认领",
    "claimed": "已认领",
    "in_progress": "进行中",
    "done": "完成",
    "canceled": "取消",
    "queued": "排队中",
    "created": "创建",
    "updated": "更新",
    "routed": "分派",
    "failover": "接手",
    "manual_review": "需人工确认",
    "paused": "暂停",
    "waiting": "待审",
    "working": "工作中",
    "online": "在线",
    "idle": "空闲",
    "offline": "离线"
  },
  "ja": {
    "open": "未担当",
    "claimed": "担当済み",
    "in_progress": "進行中",
    "done": "完了",
    "canceled": "キャンセル",
    "queued": "待機中",
    "created": "作成",
    "updated": "更新",
    "routed": "割り当て",
    "failover": "引き継ぎ",
    "manual_review": "要確認",
    "paused": "一時停止",
    "waiting": "審査待ち",
    "working": "作業中",
    "online": "オンライン",
    "idle": "待機",
    "offline": "オフライン"
  },
  "es": {
    "open": "Disponible",
    "claimed": "Asignada",
    "in_progress": "En curso",
    "done": "Completada",
    "canceled": "Cancelada",
    "queued": "En cola",
    "created": "Creada",
    "updated": "Actualizada",
    "routed": "Enrutada",
    "failover": "Reasignada",
    "manual_review": "Revisión manual",
    "paused": "En pausa",
    "waiting": "Pendiente",
    "working": "Trabajando",
    "online": "En línea",
    "idle": "Inactivo",
    "offline": "Sin conexión"
  }
};
const status = value => statuses[locale]?.[value] ?? value;
function fill(select, options) {
  const value = select.value;
  if (Array.from(select.options).some((opt,i) => opt.value !== options[i]?.value || opt.text !== options[i]?.text) ||
      select.options.length !== options.length) select.replaceChildren(...options);
  if (options.some(o => o.value === value)) select.value = value;
}
const preferences = new Map();
function wardrobe(id) {
  if (!preferences.has(id)) {
    let tone = 0;
    try { tone = Number(localStorage.getItem('studio-coat:'+id)) || 0; } catch {}
    preferences.set(id,tone);
  }
  return preferences.get(id);
}
$('coat').onchange = () => {
  if (!selected) return;
  preferences.set(selected,Number($('coat').value));
  try { localStorage.setItem('studio-coat:'+selected,$('coat').value); } catch {}
  floor();
};
function lighting() {
  const hour = new Date().getHours();
  room?.night($('light').value === 'night' || ($('light').value==='auto' && (hour<7 || hour>=19)));
}
$('light').onchange = lighting;
let cinema, signals=[];
function stopTour() {
  clearInterval(cinema);
  cinema = null;
  $('tour').setAttribute('aria-pressed','false');
  room?.focus();
}
function visit(id) {
  const i=bots.findIndex(b=>b.id===id);
  if(i<0) return;
  $('floor').value=String(Math.floor(i/size));
  selected=id;
  floor();
  room?.focus(id);
}
$('tour').onclick = () => {
  if(cinema) return stopTour();
  exitReplay();
  $('tour').setAttribute('aria-pressed','true');
  let index=0, seen;
  const next=()=>{
    if(!bots.length || document.hidden) return;
    const edge=signals.find(s=>s.toId && bots.some(b=>b.id===s.toId));
    if(edge && seen!==edge.id) {
      seen=edge.id;
      visit(edge.toId);
      room?.trace(edge.fromId,edge.toId);
    } else visit(bots[index++%bots.length].id);
  };
  next();
  cinema=setInterval(next,5500);
};
for(const id of ['reset','loft','floor','team','replay']) $(id).addEventListener('pointerdown',stopTour);
function relations(office) {
  signals = office.signals || [];
  const ids = new Set(bots.map(b=>b.id));
  const edges = signals.map(s=>({from:s.fromId||'@board',to:s.toId||'@board',kind:s.alert?'alert':s.kind}));
  for(const e of data.events) if(e.previous) edges.push({from:e.previous,to:e.owner,kind:'handoff'});
  const visible=edges.filter(e=>[e.from,e.to].every(id=>ids.has(id)||id==='@board')).slice(0,24);
  const nodes=[...new Set(['@board',...visible.flatMap(e=>[e.from,e.to]),...ids])].slice(0,12);
  drawGraph($('network'),nodes.map(id=>({id,label:id==='@board'?'Board':id})),visible,id=>{
    if(id==='@board') return;
    stopTour();
    visit(id);
    $('room').scrollIntoView({block:'center'});
  });
}

const styleName=value=>({
  quiet:t('Quiet','沉穩'),creative:t('Creative','創意'),social:t('Social','外向'),analytical:t('Analytical','分析')
})[value]||'';
function partners(id){
  const status=$('pair-status'),list=$('pair-list');
  list.replaceChildren();
  status.textContent='';
  if(!data||!id)return;
  const {profiles,friends,active,partners}=data.lounge;
  const profile=profiles.find(p=>p.id===id);
  const links=[];
  if(profile){
    const peers=friends.filter(f=>[f.sender,f.receiver].includes(id)).map(f=>f.sender===id?f.receiver:f.sender);
    status.textContent=[styleName(profile.personality),profile.autoTeam?t('Team enabled','接受組隊'):t('Team off','未開放組隊'),
      profile.coffee?t('Coffee room','茶水間'):'',t('Friends ','好友 ')+peers.length].filter(Boolean).join(' · ');
    for(const peer of peers){
      const past=partners.find(p=>[p.a,p.b].includes(id)&&[p.a,p.b].includes(peer));
      const work=active.filter(w=>[w.lead,w.helper].includes(id)&&[w.lead,w.helper].includes(peer));
      const line=node('button',peer+'   ♥ '+(past?.affinity||0)+' / 100');
      const idx=bots.findIndex(b=>b.id===peer);
      line.disabled=idx<0;
      line.onclick=()=>{stopTour();visit(peer);};
      if(idx>=0)line.append(node('small',t('Floor ','樓層 ')+(1+Math.floor(idx/size))));
      if(work.length)line.className='paired';
      for(const w of work)line.append(node('small',w.title+' · '+w.turns+'/6 · '+w.spent+'/4096'));
      if(past)line.append(node('small',t('Together · ','共同完成 · ')+past.recent.join(' / ')));
      list.append(line);
      links.push({peer,live:!!work.length,affinity:past?.affinity||0});
    }
  }
  room?.bonds(id,$('bonds').getAttribute('aria-pressed')==='true'?links:[]);
}
$('bonds').onclick=()=>{
  $('bonds').setAttribute('aria-pressed',String($('bonds').getAttribute('aria-pressed')!=='true'));
  partners(selected);
};
function inspect(id) {
  $('coat').value=String(wardrobe(id));
  selected = id;
  const bot = bots.find(b => b.id === id);
  $('detail').textContent = bot ? [bot.name, status(bot.status), bot.taskTitle || bot.id].join(' · ') :
    t('No agents on this floor','此樓層暫無成員');
  for (const el of $('team').children) el.setAttribute('aria-pressed', String(el.dataset.id === id));
  room?.highlight(id);
  partners(id);
}
function floor() {
  const offset = Number($('floor').value) * size;
  const group = bots.slice(offset,offset + size);
  room?.update(group.map(b=>({...b,coffee:data.lounge.profiles.some(p=>p.id===b.id&&p.coffee),coat:wardrobe(b.id)})));
  lighting();
  inspect(group.some(b => b.id === selected) ? selected : group[0]?.id);
}
$('floor').onchange = floor;
$('reset').onclick = () => room?.reset();
function fallback() {
  $('loft').hidden = true;
  $('fallback').hidden = false;
}
$('loft').addEventListener('webglcontextlost', fallback);
import('./loft.js').then(module => {
  room = module.createLoft($('loft'), inspect);
  floor();
}).catch(fallback);

// Snapshot the selected day's recent events while replaying. SSE updates
// still refresh the roster and report without moving the playhead.
let tape = null, timer = null;
const seek = $('seek');
function events() {
  const rows = data?.events || [];
  const incident = rows.find(e => String(e.seq) === $('incident').value);
  if (incident) {
    const related = rows.filter(e => e.taskId === incident.taskId).reverse();
    const index = related.indexOf(incident);
    return related.slice(Math.max(0,index-2),index+3);
  }
  return rows.filter(e => !$('transfers').checked || e.previous).reverse();
}
function pause() {
  clearInterval(timer);
  timer = null;
  $('play').textContent = t('Play','播放');
}
function fillIncidents() {
  const incidents = data.events.filter(e => e.taskId && ['failover','manual_review'].includes(e.reason));
  fill($('incident'),[new Option(t('All events','全部事件'),''),
    ...incidents.map(e => new Option(e.at.slice(11,19)+' · '+status(e.reason)+' · '+e.title,String(e.seq)))]);
  $('incident').disabled=!incidents.length;
}
function standby() {
  if (tape) return;
  const count = events().length;
  seek.max = Math.max(0,count-1);
  seek.value = 0;
  seek.disabled = $('play').disabled = !count;
  $('return-live').disabled = true;
  $('moment').textContent = count ? t('Recent events · ','近期事件 · ') + count + ' · UTC' :
    t('No matching events','沒有符合的事件');
}
function exitReplay() {
  pause();
  tape = null;
  $('replay').classList.remove('playing');
  room?.trace();
  if (data) fillIncidents();
  standby();
}
function showMoment() {
  if (cinema) stopTour();
  if (!tape) tape = events();
  const i = Number(seek.value);
  const e = tape[i];
  if (!e) return exitReplay();
  $('replay').classList.add('playing');
  $('return-live').disabled = false;
  const owner = e.previous ? e.previous+' → '+e.owner : e.owner;
  const idx = bots.findIndex(b => b.id === e.owner);
  $('moment').textContent = [String(e.seq)===$('incident').value?'⚠':'',String(i+1)+'/'+tape.length,e.at.slice(11,19)+' UTC',
    '#'+e.channel,e.title,owner,status(e.reason),status(e.status)].filter(Boolean).join(' · ');
  if (idx >= 0) {
    $('floor').value = String(Math.floor(idx / size));
    selected = e.owner;
    floor();
  }
  room?.trace(e.previous,e.owner);
  if (i === tape.length - 1) pause();
}
function start() {
  if (timer) return pause();
  if (Number(seek.value) === Number(seek.max)) seek.value = 0;
  showMoment();
  if (!tape || tape.length < 2) return;
  $('play').textContent = t('Pause','暫停');
  timer = setInterval(() => {
    seek.value = Number(seek.value)+1;
    showMoment();
  },Number($('speed').value));
}
$('play').onclick = start;
$('return-live').onclick = exitReplay;
$('transfers').onchange = () => { $('incident').value=''; exitReplay(); };
$('incident').onchange = () => {
  $('transfers').checked=false;
  exitReplay();
  if ($('incident').value) start();
};
$('speed').onchange = () => { if (timer) { pause(); start(); } };
seek.oninput = () => { pause(); showMoment(); };
seek.onkeydown = event => {
  if (event.key === ' ') { event.preventDefault(); start(); }
  if (event.key === 'Escape') exitReplay();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function recommend(){
  const amount=Number($('forecast').value);
  const tag=$('match-tag').value.trim().toLowerCase();
  const rows=(data?.benchmarks||[]).filter(m=>!tag||(m.skills||'').toLowerCase().split(',').includes(tag));
  const cost=m=>m.price===null?Infinity:m.price*amount/1e6;
  const grade=m=>m.success*m.samples/(m.samples+2)-Math.log1p(m.seconds??86400)*2-
    (m.price==null?15:Math.log1p(cost(m)*100)*4);
  rows.sort((a,b)=>grade(b)-grade(a));
  const best=rows.filter(m=>Number.isFinite(cost(m))).sort((a,b)=>cost(a)-cost(b))[0];
  $('suggestions').replaceChildren(...(!Number.isFinite(amount)||amount<1||amount>1e9?[]:rows.slice(0,8).map((m,i)=>
    node('p',(i===0?'★ ':'')+m.bot+' · '+m.model+' · '+m.success+'% (n='+m.samples+') · '+
      (m.seconds==null?'—':m.seconds+'s')+' · '+(m.price==null?'—':'$'+cost(m).toFixed(5))+
      (m===best?' ↓':'')+' · '+(m.skills||'')))));
}
$('forecast').oninput=$('match-tag').oninput=recommend;
function draw(report, office) {
  if (report.day !== data?.day || report.channel !== data?.channel) exitReplay();
  data = report;
  recommend();
  const ranked=data.dailyRanks||[];
  const cheapest=ranked.filter(r=>r.perTask!=null).sort((a,b)=>a.perTask-b.perTask)[0];
  $('daily-ranks').replaceChildren(...ranked.slice(0,10).map((r,i)=>node('p',
    (i===0?'🏆 ':'')+r.bot+' · ✓ '+r.delivered+' · '+(r.perTask==null?'—':'$'+r.perTask.toFixed(5))+
    (r.bot===cheapest?.bot?' ↓':''))));

  if (!tape) fillIncidents();
  const {profiles,friends}=report.lounge;
  const {messages,spent}=report.lounge.coffeeStatus;
  $('coffee-info').textContent=t('Coffee room · Today (UTC) ','茶水間 · 今日 UTC ')+messages+'/12 · '+spent+'/4096';
  const top=report.lounge.partners.slice(0,5);
  $('leaders').replaceChildren(...top.map((p,i)=>{
    const item=node('button',(i+1)+'   '+p.a+' × '+p.b+'   ·   '+p.wins+t(' wins',' 次')+'   ♥ '+p.affinity);
    item.onclick=()=>{stopTour();visit(p.a);$('room').scrollIntoView({block:'center'});};
    return item;
  }));
  if(!top.length)$('leaders').textContent=t('Complete a task together to rank here.','組隊完成任務後，即可上榜。');
  const select=$('friend-list');
  select.hidden=!profiles.length;
  fill(select,profiles.map(p=>new Option(p.id,p.id)));
  function showCircle(){
    const profile=profiles.find(p=>p.id===select.value) || profiles[0];
    $('circle').replaceChildren();
    $('profile').replaceChildren();
    $('matches').replaceChildren();
    if(!profile)return;
    const peers=friends.filter(f=>f.sender===profile.id||f.receiver===profile.id)
      .map(f=>f.sender===profile.id?f.receiver:f.sender);
    for(const [label,values] of [[t('Skills','專長'),profile.skills],[t('Interests','興趣'),profile.interests],
      [t('Looking for','尋找'),profile.seeking],[t('Friends','好友'),peers]]){
      $('profile').append(node('p',label+' · '+(values.join(' · ')||'—')));
    }
    $('profile').append(node('p',t('Auto-match','自動交友')+' · '+(profile.autoMatch?t('On','開啟'):t('Off','關閉'))));
    const candidates=[];
    for(const id of peers){
      const other=profiles.find(p=>p.id===id);
      if(!other)continue;
      const shared=profile.interests.filter(x=>other.interests.includes(x));
      const skills=[...profile.skills.filter(x=>other.seeking.includes(x)),...profile.seeking.filter(x=>other.skills.includes(x))];
      const reasons=[shared.length && t('Shared interests','共同興趣')+' · '+shared.join(', '),
        skills.length && t('Complementary skills','互補專長')+' · '+skills.join(', ')].filter(Boolean);
      const wins=report.lounge.partners.find(p=>[p.a,p.b].includes(id)&&[p.a,p.b].includes(profile.id))?.wins||0;
      if(wins) reasons.push(t('Completed together','共同完成')+' · '+wins);
      const bot=bots.find(b=>b.id===id);
      if(profile.autoTeam && other.autoTeam && bot && !bot.paused && reasons.length) {
        candidates.push({id,reasons,score:new Set(skills).size*3+shared.length+Math.min(wins,2)});
      }
    }
    candidates.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
    if(!candidates.length)$('matches').textContent=t('No matching teammates','暫無符合條件的搭檔');
    for(const match of candidates.slice(0,3)){
      const button=node('button',match.id+' · '+match.reasons.join(' / '));
      button.onclick=()=>{
        stopTour();
        exitReplay();
        visit(match.id);
        $('room').scrollIntoView({block:'center'});
      };
      $('matches').append(button);
    }
    if(peers.length)drawGraph($('circle'),[profile.id,...peers.slice(0,10)].map(id=>({id,label:id})),
      peers.slice(0,10).map(to=>({from:profile.id,to,kind:'friends'})),id=>{select.value=id;showCircle();});
  }
  select.onchange=showCircle;
  fill($('project'), [new Option(t('All projects','所有專案'),''), ...data.projects.map(p => new Option('#'+p.channel,p.channel))]);
  const people = new Map(data.people.map(p => [p.bot,p]));
  bots = office.bots.filter(b => !data.channel || people.has(b.id) || b.channels.includes(data.channel) || data.events.some(e => e.owner === b.id || e.previous === b.id)).map(bot => {
    const taskTitle = people.get(bot.id)?.currentTitle || (data.channel ? null : bot.taskTitle);
    const working = taskTitle && !bot.paused && !bot.waitingApproval && bot.status !== 'offline';
    return { ...bot, taskTitle, status: working ? 'working' : bot.status };
  });
  localWorld?.sync(bots.map(b=>({uid:b.id,status:b.status})));
  showCircle();
  fill($('floor'), Array.from({length: Math.max(1,Math.ceil(bots.length / size))}, (_,i) =>
    new Option(t('Floor ','樓層 ') + (i+1),String(i))));
  const tokens = data.usage.reduce((n,u) => n+u.input+u.output,0);
  const spend = data.usage.reduce((n,u) => n+u.reported+u.estimated,0);
  $('stats').replaceChildren(...[
    [t('Created','新增'),data.totals.created],[t('Completed','完成'),data.totals.done],
    [t('Failovers','逾時接手'),data.totals.transfers],['Tokens',tokens.toLocaleString()],
    [t('USD incl. estimates','美元（含估算）'),data.usage.length ? spend.toFixed(4) : '—'],
  ].map(([label,value]) => {
    const item = node('div',label);
    item.append(node('strong',value));
    return item;
  }));
  $('team').replaceChildren(...bots.map((b,i) => {
    const p = people.get(b.id);
    const xp = p?.xp || 0;
    const btn = node('button',b.name);
    btn.className = 'member';
    btn.dataset.id = b.id;
    const skills = data.skills.filter(s => s.bot === b.id).slice(0,4).map(s => s.skill+' ×'+s.wins);
    btn.append(node('b','Lv.'+(1+Math.floor(xp/100))+' · '+xp+' XP'),
      node('small',[status(b.status),t('Active ','進行中 ')+(p?.active || 0),...skills].join(' · ')));
    btn.onclick = () => { $('floor').value = String(Math.floor(i/size)); selected = b.id; floor(); };
    return btn;
  }));
  floor();
  $('usage').replaceChildren(...data.usage.map(u => {
    const row = document.createElement('tr');
    for (const v of [u.bot,u.input,u.output,u.reported.toFixed(6),u.estimated.toFixed(6),u.unpriced]) row.append(node('td',v));
    return row;
  }));
  if (!data.usage.length) $('usage').append(node('tr',t('No usage submitted','尚未回報用量')));
  $('model-health').replaceChildren(
    ...(data.models||[]).map(m=>node('p',m.bot+' · '+m.model+' · '+m.tokens+' tokens · '+(m.usd==null?'—':'$'+m.usd.toFixed(5))+
      ' · '+(m.perMillion==null?'—':'$'+m.perMillion.toFixed(3)+'/1M')+' · '+t('Unpriced events','未計價事件')+' '+m.unpriced+
      (m.estimated?' · '+t('Estimated USD','估算 USD'):''))),
    ...(data.warnings||[]).map(w=>node('p','⚠ '+w.bot+' · '+w.id+(w.stale?' · '+t('Stalled','進度逾時'):'')+(w.duplicate?' · '+t('Duplicate title','同名任務'):''))),
    ...(data.spikes||[]).map(s=>node('p','⚠ '+s.bot+' · $'+s.today.toFixed(4)+' / '+t('Daily average','日均')+' $'+s.baseline.toFixed(4))));
  $('events').replaceChildren(...data.events.map(e => node('div',
    [e.at.slice(11,19), '#'+e.channel, e.owner, e.title,status(e.reason),status(e.status)].filter(Boolean).join(' · '))));
  for(const [i,id] of ['planner','pro','con','judge'].entries()){
    const choices=[t('Manager','經理'),t('For','正方'),t('Against','反方'),t('Moderator','主持')];
    fill($(id),[new Option(choices[i],''),...office.bots.filter(b=>!b.paused).map(b=>new Option(choices[i]+' · '+b.id,b.id))]);
  }
  const flows = new Map();
  for (const s of data.flows) {
    if (!flows.has(s.flow)) {
      const bar = node('div','#'+s.channel);
      bar.className = 'flow';
      flows.set(s.flow,bar);
    }
    const item = node('span',(s.position+1)+'. '+s.title+(s.prerequisites?' ← '+s.prerequisites:'')+' · '+status(s.status || 'queued')+(s.owner ? ' · '+s.owner : ''));
    item.className = s.status || 'queued';
    const bar = flows.get(s.flow);

    bar.insertBefore(item,bar.firstChild.nextSibling);
  }
  for(const [id,bar] of flows) {
    const s=data.flows.find(f=>f.flow===id);
    const cap=node('button','$'+s.spent.toFixed(4)+' / '+(s.budget ?? '∞')+' ✎');
    if(s.budget && s.spent>=s.budget) cap.className='limit';
    cap.onclick=async()=>{
      const budget=prompt(t('New USD limit','新美元上限'),s.budget||'');
      if(!budget) return;
      try { await admin('workflows/'+id+'/budget',{budget:Number(budget)},'PUT'); load(); }
      catch { $('result').textContent=t('Check admin token and budget','請檢查管理員權杖和上限'); }
    };
    bar.append(cap);
  }
  $('flows').replaceChildren(...flows.values());
  standby();
  relations(office);
  prepareDownload();
}
async function load() {
  if (running) { again = true; return; }
  running = true;
  try {
    const q = new URLSearchParams({ day: $('day').value, channel: $('project').value });
    const get = async url => {
      const res = await fetch(url,{ signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw Error();
      return res.json();
    };
    const [report, office] = await Promise.all([get('/api/studio?'+q),get('/api/office3d')]);
    if (!again) draw(report,office);
    $('error').textContent = '';
  } catch {
    $('error').textContent = t('Could not refresh data','資料更新失敗');
  } finally {
    running = false;
    if (again) { again = false; load(); }
  }
}
$('project').onchange = () => { $('channel').value = $('project').value || 'general'; load(); };
$('day').onchange = load;
function prepareDownload() {
  const a = $('download');
  const text = [data.day+' UTC · '+(data.channel || '*'), $('stats').innerText,
    $('usage').closest('table').innerText, $('daily-ranks').innerText, $('events').innerText].join('\n\n');
  a.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
  a.download = 'report-'+data.day+'.txt';
  a.hidden = false;
}
function showPlan(steps) {
  if(!Array.isArray(steps)||steps.length<2||steps.length>12||steps.some((s,i)=>
    typeof s?.title!=='string'||!s.title.trim()||s.title.length>200||
    !Array.isArray(s.tags)||!s.tags.every(tag=>typeof tag==='string')||
    (s.after!==undefined && (!Array.isArray(s.after)||!s.after.every(n=>Number.isInteger(n)&&n>=1&&n<=i))))) throw Error();
  $('steps').replaceChildren();
  for(const s of steps) step(s.title,s.tags.join(','),s.after);
  $('plan-status').textContent=t('Review the draft before launch','請先檢查提案，再啟動流程');
}
$('fusion').onchange=async e=>{
  try{
    const file=e.target.files[0];
    if(!file||file.size>16384)throw Error();
    const {steps}=JSON.parse(await file.text());
    if(!Array.isArray(steps)||steps.some(s=>!Array.isArray(s?.tags)||s.tags.length>8||
       s.tags.some(tag=>typeof tag!=='string'||!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(tag))))throw Error();
    showPlan(steps);
    $('auto-route').checked=false;
  }catch{$('plan-status').textContent=t('Invalid plan','提案格式不符');}
  finally{e.target.value='';}
};
$('company').onclick=()=>{
  const goal=$('goal').value.trim();
  if(!goal)return $('goal').focus();
  const roles=[['PM','plan',[]],['UX','design',[1]],['API','backend',[1]],['UI','frontend',[2,3]],
    ['QA','test',[4]],['Review A','review',[4]],['Review B','review',[4]],
    ['Consensus','judge',[5,6,7]],['Release checklist · request human approval','release',[8]]];
  showPlan(roles.map(([role,tag,after])=>({title:role+' · '+goal,tags:[tag],after})));
  $('auto-route').checked=true;
  $('budget').focus();
};
$('draft').onclick = () => {
  const goal=$('goal').value.trim();
  if(!goal) return $('goal').focus();
  const research=/分析|研究|research|report/i.test(goal);
  const work=research ? [['sources',t('Gather sources','蒐集來源')],['data',t('Analyze evidence','整理證據')]] :
    [['code',t('Implement','實作')],['test',t('Design tests','設計測試')]];
  showPlan([{title:t('Scope','需求範圍')+' · '+goal,tags:['plan'],after:[]},
    ...work.map(([tag,label])=>({title:label+' · '+goal,tags:[tag],after:[1]})),
    {title:t('Review','整合審查')+' · '+goal,tags:['review'],after:[2,3]}]);
};
async function admin(path,body,method='POST') {
  if(!$('token').value) { $('token').focus(); throw Error(); }
  const res=await fetch('/api/admin/'+path,{method,headers:{'content-type':'application/json','x-admin-token':$('token').value},body:JSON.stringify(body)});
  if(!res.ok) throw Error();
  return res.json();
}
for(const id of ['delegate','import-plan','debate']) $(id).onclick=async()=>{
  $(id).disabled=true;
  const goal=$('goal').value.trim(), channel=$('channel').value.trim();
  try {
    if(id==='import-plan') {
      const task=sessionStorage.getItem('studio-proposal');
      if(!task) throw Error();
      const result=await (await fetch('/api/board-tasks/'+encodeURIComponent(task))).json();
      if(result.task.status!=='done'||result.task.channel!==channel) throw Error();
      showPlan(JSON.parse(result.task.resultSummary).steps);
      return;
    }
    if(!goal) { $('goal').focus(); return; }
    if(id==='delegate') {
      const owner=$('planner').value;
      if(!owner) throw Error();
      const {task}=await admin('board-tasks',{title:'Plan · '+goal,channel,tags:['plan'],
        description:'Propose a DAG for this goal. Return only JSON in board_task_update result_summary with status done. Schema: {"steps":[{"title":"...","tags":["plan"],"after":[]},{"title":"...","tags":["code"],"after":[1]}]}. 2-12 steps, earlier 1-based dependency numbers only. Do not execute steps.'});
      sessionStorage.setItem('studio-proposal',task.id);
      await admin('board-tasks/'+encodeURIComponent(task.id)+'/route',{minutes:30,pool:[{id:owner,skills:[]}]});
      $('plan-status').textContent=t('Planning task · ','規劃任務 · ')+task.id;
    } else {
      const participants=['pro','con','judge'].map(k=>$(k).value);
      if(new Set(participants).size!==3||participants.includes('')) throw Error();
      const [pro,con,judge]=participants;
      await admin('meetings',{title:('Debate · '+goal).slice(0,90),channel,participants,max_rounds:3,
        agenda:goal+'\n'+pro+' argues for. '+con+' challenges. '+judge+' moderates. Round 1: claims with sources. Round 2: rebuttals and evidence. Round 3: compare alternatives. Moderator summarizes agreement, risks and a decision for human review.'});
      $('plan-status').textContent=t('Open Meeting Room to follow the debate','請至會議室查看三方辯論');
    }
  } catch { $('plan-status').textContent=t('Check token, channel, bot selection or proposal readiness','請檢查權杖、頻道、Bot 選擇與提案狀態'); }
  finally { $(id).disabled=false; }
};
async function memories() {
  try {
    const res=await fetch('/api/memory?q='+encodeURIComponent($('memory-filter').value.trim()));
    if(!res.ok) throw Error();
    const entries=(await res.json()).entries;
    const labels=new Map(),edges=[],detail=new Map();
    for(const e of entries.slice(0,5)) {
      const id='m'+detail.size, author='a:'+e.authorId, space='n:'+e.namespace;
      labels.set(author,e.authorId);labels.set(id,e.key);labels.set(space,'#'+e.namespace);
      edges.push({from:author,to:id,kind:'message'},{from:id,to:space,kind:'wake'});
      detail.set(id,JSON.stringify(e.value,null,2));
    }
    drawGraph($('knowledge'),[...labels].map(([id,label])=>({id,label})),edges,id=>{
      $('knowledge-text').textContent=detail.get(id) || edges.filter(e=>e.from===id||e.to===id).map(e=>labels.get(e.from)+' → '+labels.get(e.to)).join('\n');
    });
    $('knowledge-text').textContent=entries.length?t('Select a node','點選節點查看內容'):t('No entries','沒有記憶');
  } catch { $('knowledge-text').textContent=t('Unable to load memory','無法載入記憶'); }
}
$('memory-search').onclick=memories;
memories();
function step(title='',tags='',after) {
  const list = $('steps');
  if (list.children.length >= 12) return;
  const card = document.createElement('div');
  card.className = 'step';
  card.draggable = true;
  const actions = document.createElement('span');
  for (const [icon, action] of [
    ['←',() => card.previousElementSibling?.before(card)],
    ['→',() => card.nextElementSibling?.after(card)],
    ['×',() => { if (list.children.length > 2) card.remove(); }],
  ]) {
    const btn = node('button',icon);
    btn.type = 'button';
    btn.onclick = action;
    actions.append(btn);
  }
  card.append(node('b','⠿'),actions);
  card.ondragstart = () => { drag = card; };
  card.ondragend = () => { drag = null; };
  card.ondragover = e => e.preventDefault();
  card.ondrop = e => {
    e.preventDefault();
    if (drag && drag !== card) {
      if (drag.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) card.after(drag);
      else card.before(drag);
    }
  };
  const name = document.createElement('input');
  name.required = true;
  name.maxLength = 200;
  name.placeholder = t('Step name','步驟名稱');
  name.value = title;
  const skill = document.createElement('input');
  skill.placeholder = t('Tags, comma separated','標籤，以逗號分隔');
  skill.value = tags;
  const deps = document.createElement('input');
  deps.placeholder=t('Depends on','前置編號');
  deps.value=after ? (after.join(',')||'0') : '';
  card.append(name,skill,deps);
  list.append(card);
}
for (const [english,tw,tag] of [['Plan','規劃','plan'],['Implement','實作','code'],['Review','審查','review']]) {
  step(t(english,tw),tag);
  const name=$('steps').lastElementChild.querySelector('input');
  name.dataset.template=english;
  name.dataset.tw=tw;
  name.addEventListener('input',()=>{ delete name.dataset.template; },{once:true});
}
$('add').onclick = () => step();
let pendingFlow;
$('builder').onsubmit = async e => {
  e.preventDefault();
  $('launch').disabled = true;
  const steps = Array.from($('steps').children, card => {
    const [name,skill,deps] = card.querySelectorAll('input');
    const raw=deps.value.trim();
    const after=raw==='0'?[]:raw?raw.split(/[,\s]+/).map(Number):undefined;
    return { title:name.value, tags:skill.value.split(/[,\s]+/).filter(Boolean),after };
  });
  try {
    const body=JSON.stringify({channel:$('channel').value, steps,auto:$('auto-route').checked,budget:$('budget').value ? Number($('budget').value):undefined});
    if (pendingFlow?.body!==body) pendingFlow={body,key:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')};
    const res = await fetch('/api/admin/workflows', {
      method:'POST',headers:{'content-type':'application/json','x-admin-token':$('token').value,'Idempotency-Key':pendingFlow.key},
      body,signal:AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error();
    pendingFlow=null;
    $('result').textContent = t('Started · see Task Wall','已啟動，請查看任務牆');
    $('token').value = '';
    load();
  } catch { $('result').textContent = t('Check token and input. If disconnected, retry unchanged on this page.','請檢查權杖與輸入。若斷線，可在本頁重試相同內容。'); }
  finally { $('launch').disabled = false; }
};
const feed = window.EventSource && new EventSource('/api/events');
if (feed) {
  feed.onmessage = () => { $('live').textContent = '● LIVE'; if (!document.hidden) load(); };
  feed.onerror = () => { $('live').textContent = t('Reconnecting','重新連線中'); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); },30000);
load();

let weeklyRequest=0, checkRequest=0;
async function loadWeek(){
  const request=++weeklyRequest;
  $('week-download').hidden=true;
  try {
    const response=await fetch('/api/studio/week',{signal:AbortSignal.timeout(10000)});
    if(!response.ok) throw Error();
    const report=await response.json();
    if(request!==weeklyRequest)return;
    const lines=[
      report.from+' → '+report.until,
      t('Blocked wakes','攔下喚醒')+' · '+report.blocked,
      t('Tasks recovered','救回任務')+' · '+report.tasks,
      t('Recoveries','恢復次數')+' · '+report.recoveries,
      t('Mean recovery time (min)','平均恢復時間（分鐘）')+' · '+(report.minutes??'—')
    ];
    $('week').textContent=lines.slice(1).join('   /   ');
    const link=$('week-download');
    link.download='workspace-week-'+report.until.slice(0,10)+'.txt';
    link.href='data:text/plain;charset=utf-8,'+encodeURIComponent(lines.join('\n'));
    link.hidden=false;
  } catch {
    if(request===weeklyRequest)$('week').textContent=t('Could not refresh data','資料更新失敗');
  }
}
loadWeek();
setInterval(()=>{if(!document.hidden)loadWeek();},300000);

function clearCheck(){
  checkRequest++;
  $('diagnosis').replaceChildren();
  $('checkup').disabled=false;
}
for(const id of ['channel','token','project'])$(id).addEventListener('input',clearCheck);
$('checkup').onclick=async()=>{
  const token=$('token').value.trim(), channel=$('channel').value.trim()||'general';
  const result=$('diagnosis');
  const error=t('Check the admin token and channel.','請檢查管理員權杖與頻道。');
  if(!token){result.textContent=error;$('token').focus();return;}
  const request=++checkRequest;
  $('checkup').disabled=true;
  result.textContent='…';
  try {
    const res=await fetch('/api/admin/checkup?'+new URLSearchParams({channel}),{
      headers:{'x-admin-token':token},signal:AbortSignal.timeout(10000)
    });
    if(!res.ok)throw Error();
    const report=await res.json();
    if(request!==checkRequest)return;
    const advice={
      disabled:t('Enable the agent in settings.','請在設定中啟用 Bot。'),
      paused:t('Review the agent pause.','檢查 Bot 暫停設定。'),
      unseen:t('Never seen. Check the MCP URL and token.','從未連線，請檢查 MCP 網址與權杖。'),
      inactive:t('No activity for 15 min. Check the client.','15 分鐘沒有活動，請檢查客戶端。'),
      endpoint:t('Configure the webhook URL.','請設定 webhook 網址。'),
      noAccess:t('No read access. Review channel membership.','無讀取權限，請檢查頻道成員。'),
      readOnly:t('Read only. Review write access before assigning work.','唯讀，派工前請檢查寫入權限。')
    };
    result.replaceChildren(node('p','#'+report.channel));
    if(report.paused)result.append(node('p',t('Review the global pause.','檢查全域暫停設定。')));
    if(!report.bots.length)result.append(node('p',t('Add an agent on the dashboard.','請在儀表板新增 Bot。')));
    for(const bot of report.bots)result.append(node('p',bot.id+' · '+
      (bot.issues.map(key=>advice[key]).join(' ')||t('No issues detected','未發現問題'))));
  } catch {
    if(request===checkRequest)result.textContent=error;
  } finally {if(request===checkRequest)$('checkup').disabled=false;}
};

$('town-toggle').onclick=async()=>{
  const panel=$('local-town');
  if(localWorld){localWorld();localWorld=null;panel.hidden=true;panel.replaceChildren();$('town-toggle').setAttribute('aria-expanded','false');return;}
  $('town-toggle').disabled=true;
  panel.hidden=false;
  const add=(parent,tag,txt)=>{const e=document.createElement(tag);e.textContent=txt;parent.append(e);return e;};
  const button=(parent,txt,fn)=>{const b=add(parent,'button',txt);b.type='button';b.onclick=fn;return b;};
  const labels={town:'城鎮',park:'公園',cafe:'咖啡廳',office:'辦公室',room:'小屋',game:'遊戲室',event:'活動',skill:'技能',night:'日夜',weather:'天氣',photo:'合照',wave:'揮手',plaza:'工作區',tour:'觀光模式'};
  try{
    const [{buildTown},T]=await Promise.all([import('./town-scene.js'),import('./three.module.js')]);
    localWorld=buildTown(panel,{rows:bots.map((b,i)=>({uid:b.id,name:b.name,status:b.status,look:i})),add,button,
      t:key=>t(key,labels[key]||key),navigate:()=>$('team').scrollIntoView(),
      enter:i=>$(['daily-ranks','debate','company','team','stats','events','usage'][i]).scrollIntoView({block:'center'}),
      passport:c=>{const i=bots.findIndex(b=>b.id===c.uid);if(i>=0){$('floor').value=String(Math.floor(i/size));selected=c.uid;floor();$('team').scrollIntoView();}}},T);
    $('town-toggle').setAttribute('aria-expanded','true');
  }catch{panel.textContent=t('WebGL unavailable','無法使用 WebGL');}
  finally{$('town-toggle').disabled=false;}
};
