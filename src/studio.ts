import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { createId } from './crypto.js';
import { ServiceError } from './errors.js';
import { normalizeBoardTaskCreate, type BoardTask } from './task-wall.js';

export const usageSchema = z.object({
  model: z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/).optional(),
  event_id: z.string().trim().min(1).max(100),
  input_tokens: z.number().int().min(0).max(1e9),
  output_tokens: z.number().int().min(0).max(1e9),
  usd: z.number().nonnegative().max(100000).optional(),
  estimated: z.boolean().default(true),
}).strict();
export const resumeSchema = z.object({
  progress: z.string().trim().min(1).max(2000),
  next: z.string().trim().min(1).max(1000),
  decisions:z.array(z.string().trim().min(1).max(240)).max(8).optional(),
  tests:z.array(z.string().trim().min(1).max(160)).max(8).optional(),
  files: z.array(z.string().max(256)).max(20).optional(),
}).strict();
export type Progress = {
  failure?:string;
  unavailable?: 'quota' | 'outage';
  resultSummary?: string;
  usage?: z.infer<typeof usageSchema>;
  checkpoint?: z.infer<typeof resumeSchema>;
};
export const workflowSchema = z.object({
  channel: z.string().max(40),
  budget: z.number().positive().max(100000).optional(),
  auto: z.boolean().optional(),
  steps: z.array(z.object({
    title: z.string().trim().min(1).max(200),
    tags: z.array(z.string()).max(8),
    after: z.array(z.number().int().positive()).max(11).optional(),
  }).strict()).min(2).max(12),
}).strict();

export class Studio {
  constructor(private db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS task_failures(
        task TEXT REFERENCES board_tasks(id) ON DELETE CASCADE, author TEXT, code TEXT, at TEXT, attempts INTEGER,
        PRIMARY KEY(task,author,code));
      CREATE TABLE IF NOT EXISTS usage_events(
        bot TEXT, event_id TEXT, task TEXT REFERENCES board_tasks(id), at TEXT,
        input INTEGER, output INTEGER, micros INTEGER, estimated INTEGER,
        PRIMARY KEY(bot,event_id));
      CREATE TABLE IF NOT EXISTS usage_models(
        bot TEXT,event_id TEXT,model TEXT NOT NULL,PRIMARY KEY(bot,event_id),
        FOREIGN KEY(bot,event_id) REFERENCES usage_events(bot,event_id) ON DELETE CASCADE);
      CREATE INDEX IF NOT EXISTS usage_at ON usage_events(at);
      CREATE TABLE IF NOT EXISTS task_resume(
        task TEXT PRIMARY KEY REFERENCES board_tasks(id), author TEXT, at TEXT, snapshot TEXT);
      CREATE TABLE IF NOT EXISTS workflow_steps(
        flow TEXT, position INTEGER, id TEXT UNIQUE, channel TEXT, title TEXT, tags TEXT,
        PRIMARY KEY(flow,position));
      CREATE INDEX IF NOT EXISTS history_at ON task_history(at);
      CREATE TABLE IF NOT EXISTS flow_policy(flow TEXT PRIMARY KEY, budget INTEGER, auto INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS flow_edges(child TEXT, parent TEXT, PRIMARY KEY(child,parent));
      CREATE INDEX IF NOT EXISTS parent_steps ON flow_edges(parent);
      INSERT OR IGNORE INTO flow_edges SELECT n.id,s.id FROM workflow_steps s JOIN workflow_steps n
        ON n.flow=s.flow AND n.position=s.position+1 WHERE NOT EXISTS
        (SELECT 1 FROM flow_policy p WHERE p.flow=s.flow);
      INSERT OR IGNORE INTO flow_policy SELECT DISTINCT flow,NULL,0 FROM workflow_steps;
      CREATE INDEX IF NOT EXISTS usage_task ON usage_events(task);
      DROP TRIGGER IF EXISTS advance_flow;
      CREATE TRIGGER IF NOT EXISTS advance_graph AFTER UPDATE OF status ON board_tasks
      WHEN new.status='done' AND old.status!='done' BEGIN
        INSERT INTO board_tasks(id,title,description,channel,priority,tags,status,created_by,created_at,updated_at)
        SELECT n.id,n.title,substr((SELECT group_concat('Previous task: '||t.id||char(10)||coalesce(t.result_summary,''),char(10))
          FROM flow_edges f JOIN board_tasks t ON f.parent=t.id WHERE f.child=n.id),1,8000),
          n.channel,'normal',n.tags,'open','admin',new.updated_at,new.updated_at
        FROM flow_edges e JOIN workflow_steps n ON n.id=e.child
        WHERE e.parent=new.id AND NOT EXISTS(SELECT 1 FROM board_tasks WHERE id=n.id)
          AND NOT EXISTS(SELECT 1 FROM flow_edges f LEFT JOIN board_tasks t ON t.id=f.parent
            WHERE f.child=n.id AND t.status IS NOT 'done');
      END;
    `);
  }

  revision() {
    return this.db.prepare('SELECT total_changes() AS n').get()!.n;
  }

  plan(input: z.infer<typeof workflowSchema>) {
    const flow = createId('flow');
    const steps = input.steps.map(step => ({
      ...normalizeBoardTaskCreate({ title:step.title, tags:step.tags, channel: input.channel }), id: createId('btask'),
    }));
    const insert = this.db.prepare('INSERT INTO workflow_steps VALUES(?,?,?,?,?,?)');
    steps.forEach((s, i) => insert.run(flow, i, s.id, s.channel, s.title, JSON.stringify(s.tags)));
    this.db.prepare('INSERT INTO flow_policy VALUES(?,?,?)')
      .run(flow,input.budget === undefined ? null : Math.max(1,Math.round(input.budget*1e6)),Number(!!input.auto));
    const edge = this.db.prepare('INSERT INTO flow_edges VALUES(?,?)');
    const roots = steps.filter((step,i) => {
      const deps = input.steps[i].after ?? (i ? [i] : []);
      for (const parent of new Set(deps)) {
        if (parent>i) throw new ServiceError('invalid_input','Only earlier steps can be prerequisites',400);
        edge.run(step.id, steps[parent-1].id);
      }
      return !deps.length;
    });
    return { flow, roots };
  }

  exhausted(id: string) {
    return !!this.db.prepare(`SELECT 1 FROM workflow_steps s JOIN flow_policy p ON p.flow=s.flow
      WHERE s.id=? AND p.budget IS NOT NULL AND p.budget <= (SELECT coalesce(sum(u.micros),0)
        FROM workflow_steps n JOIN usage_events u ON n.id=u.task WHERE n.flow=p.flow)`).get(id);
  }

  budget(flow: string, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) throw new ServiceError('invalid_input','Invalid budget');
    const changed=this.db.prepare('UPDATE flow_policy SET budget=? WHERE flow=?')
      .run(Math.max(1,Math.round(amount*1e6)),flow);
    if (!changed.changes) throw new ServiceError('not_found','Unknown flow',404);
  }

  ready() {
    return this.db.prepare(`SELECT t.id FROM board_tasks t JOIN workflow_steps w ON t.id=w.id
      JOIN flow_policy p ON p.flow=w.flow WHERE p.auto=1 AND t.status='open'
      AND NOT EXISTS(SELECT 1 FROM task_history h WHERE h.task_id=t.id AND h.status='claimed')`)
      .all().map(row=>String(row.id));
  }

  expertise(channel: string) {
    return this.db.prepare(`SELECT claimed_by AS bot,j.value AS tag FROM board_tasks t,json_each(t.tags) j
      WHERE t.status='done' AND claimed_by IS NOT NULL AND t.channel=? GROUP BY claimed_by,j.value`)
      .all(channel);

  }

  priorFailures(task:BoardTask){
    return this.db.prepare(`SELECT f.code,sum(f.attempts) attempts,max(f.at) last
      FROM task_failures f JOIN board_tasks t ON t.id=f.task
      WHERE t.channel=? AND (t.id=? OR EXISTS(SELECT 1 FROM json_each(t.tags) a
      JOIN json_each(?) b ON a.value=b.value)) GROUP BY f.code ORDER BY last DESC LIMIT 5`)
      .all(task.channel,task.id,JSON.stringify(task.tags));
  }

  failed(id:string,author:string,code:string,at:string){
    const r=this.db.prepare(`INSERT INTO task_failures VALUES(?,?,?,?,1)
      ON CONFLICT(task,author,code) DO UPDATE SET at=excluded.at,attempts=attempts+1 RETURNING attempts`)
      .get(id,author,code,at);
    return Number(r?.attempts);
  }

  save(task: BoardTask, author: string, at: string, progress: Progress) {
    if (progress.usage) {
      const u = usageSchema.parse(progress.usage);
      const result = this.db.prepare(`INSERT INTO usage_events VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(bot,event_id) DO NOTHING`).run(author, u.event_id, task.id, at, u.input_tokens,
        u.output_tokens, u.usd === undefined ? null : Math.round(u.usd * 1e6), Number(u.estimated));
      if (!result.changes) throw new ServiceError('conflict', 'Usage event already recorded', 409);
      if(u.model)this.db.prepare('INSERT INTO usage_models VALUES (?,?,?)').run(author,u.event_id,u.model);
    }
    if (progress.checkpoint || progress.resultSummary?.trim()) {
      const snapshot = progress.checkpoint ? resumeSchema.parse(progress.checkpoint) :
        { progress: progress.resultSummary };
      this.db.prepare(`INSERT INTO task_resume VALUES(?,?,?,?)
        ON CONFLICT(task) DO UPDATE SET author=excluded.author, at=excluded.at,
        snapshot=CASE WHEN ? THEN excluded.snapshot ELSE json_patch(task_resume.snapshot,excluded.snapshot) END`)
        .run(task.id, author, at, JSON.stringify(snapshot), Number(!!progress.checkpoint));
    }
  }

  restore(tasks: BoardTask[], actor: string) {
    const active = tasks.filter(t => t.claimedBy === actor && ['claimed', 'in_progress'].includes(t.status));
    if (!active.length) return tasks;
    const rows = this.db.prepare('SELECT * FROM task_resume WHERE task IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(active.map(t => t.id)));
    const byId = new Map(rows.map(r => [r.task, { author: r.author, at: r.at, ...JSON.parse(String(r.snapshot)) }]));
    return tasks.map(t=>{
      if(t.claimedBy!==actor||!['claimed','in_progress'].includes(t.status))return t;
      const prior=this.priorFailures(t);
      return {...t,...(byId.has(t.id)?{resume:byId.get(t.id)}:{}),...(prior.length?{priorFailures:prior}:{})};
    });
  }

  // Workspace totals for a rolling seven-day window. Recovery is counted
  // when progress resumes, including rescues initiated before the window.
  week(now: Date) {
    const from = new Date(now.getTime()-7*86400000).toISOString();
    const until = now.toISOString();
    const wakes = this.db.prepare(`SELECT count(*) AS blocked FROM wake_events
      WHERE created_at>=? AND created_at<? AND status IN ('blocked_hop_limit','blocked_cooldown','blocked_budget')`).get(from,until);
    const recovery = this.db.prepare(`SELECT count(*) AS recoveries, count(DISTINCT task) AS tasks,
      round(avg((unixepoch(recovered)-unixepoch(stalled))/60.0),1) AS minutes
      FROM rescue_events WHERE recovered>=? AND recovered<?`).get(from,until);
    return {from,until,...wakes,...recovery};
  }

  benchmarks(end:string,channel:string){
    // One sample per task and reporting bot/model. A transfer away counts as a missed delivery.
    return this.db.prepare(`WITH samples AS (
      SELECT t.id,u.bot,coalesce(m.model,'—') model,t.tags,
        max(CASE WHEN h.status='done' AND h.owner=u.bot THEN 1 ELSE 0 END) delivered,
        max(unixepoch(h.at)-unixepoch(t.created_at)) seconds
      FROM usage_events u JOIN board_tasks t ON t.id=u.task
        JOIN task_history h ON h.task_id=t.id AND h.status IN ('done','canceled') AND h.at<?
        LEFT JOIN usage_models m ON m.bot=u.bot AND m.event_id=u.event_id
      WHERE u.at>=date(?,'-30 days') AND u.at<? AND (?='' OR t.channel=?)
      GROUP BY t.id,u.bot,m.model
    ), prices AS (
      SELECT u.bot,coalesce(m.model,'—') model,
        sum(u.micros)*1.0/nullif(sum(u.input+u.output),0) price
      FROM usage_events u JOIN board_tasks t ON t.id=u.task LEFT JOIN usage_models m
        ON u.bot=m.bot AND u.event_id=m.event_id
      WHERE u.at>=date(?,'-30 days') AND u.at<? AND u.micros IS NOT NULL AND (?='' OR t.channel=?)
      GROUP BY u.bot,m.model
    )
    SELECT s.bot,s.model,count(*) samples,round(avg(delivered)*100) success,
      round(avg(CASE WHEN delivered THEN seconds END)) seconds,p.price,
      (SELECT group_concat(DISTINCT j.value) FROM samples z,json_each(z.tags) j
       WHERE z.bot=s.bot AND z.model=s.model AND z.delivered) skills
    FROM samples s LEFT JOIN prices p ON p.bot=s.bot AND p.model=s.model
    GROUP BY s.bot,s.model ORDER BY success DESC,samples DESC LIMIT 100`)
      .all(end,end,end,channel,channel,end,end,channel,channel);
  }

  report(day: string, channel: string) {
    const start = day + 'T00:00:00.000Z';
    const end = new Date(Date.parse(start) + 86400000).toISOString();
    const usage = this.db.prepare(`SELECT bot, sum(input) AS input, sum(output) AS output,
      sum(CASE WHEN estimated=0 THEN micros ELSE 0 END)/1e6 AS reported,
      sum(CASE WHEN estimated=1 THEN micros ELSE 0 END)/1e6 AS estimated,
      count(*)-count(micros) AS unpriced
      FROM usage_events u JOIN board_tasks t ON t.id=u.task
      WHERE at>=? AND at<? AND (?='' OR t.channel=?) GROUP BY bot`).all(start,end,channel,channel);
    const events = this.db.prepare(`SELECT h.seq,h.task_id AS taskId,h.at,h.owner,h.status,h.reason,t.title,t.channel,
      CASE WHEN h.status IN ('claimed','in_progress') AND h.owner IS NOT NULL THEN
        (SELECT CASE WHEN prior.status IN ('claimed','in_progress') THEN prior.owner END FROM task_history prior
          WHERE prior.task_id=h.task_id AND prior.seq<h.seq
          ORDER BY prior.seq DESC LIMIT 1)
      END AS priorOwner
      FROM task_history h JOIN board_tasks t ON t.id=h.task_id
      WHERE h.at>=? AND h.at<? AND (?='' OR t.channel=?) ORDER BY h.seq DESC LIMIT 100`)
      .all(start,end,channel,channel).map(({priorOwner,...event}) => ({
        ...event, previous: priorOwner !== event.owner ? priorOwner : null,
      }));
    const totals = this.db.prepare(`SELECT count(DISTINCT CASE WHEN h.status='done' THEN t.id END) AS done,
      count(*) FILTER (WHERE h.reason='failover') AS transfers,
      count(*) FILTER (WHERE h.reason='created') AS created
      FROM task_history h JOIN board_tasks t ON t.id=h.task_id
      WHERE h.at>=? AND h.at<? AND (?='' OR t.channel=?)`).get(start,end,channel,channel);
    const people = this.db.prepare(`SELECT claimed_by AS bot,sum(status='done')*10 AS xp,
      sum(status IN ('claimed','in_progress')) AS active,
      min(CASE WHEN status IN ('claimed','in_progress') THEN title END) AS currentTitle FROM board_tasks
      WHERE claimed_by IS NOT NULL AND (?='' OR channel=?) GROUP BY claimed_by`).all(channel,channel);
    const skills = this.db.prepare(`SELECT claimed_by AS bot,j.value AS skill,count(*) AS wins
      FROM board_tasks t,json_each(t.tags) j WHERE t.status='done' AND claimed_by IS NOT NULL
      AND (?='' OR t.channel=?) GROUP BY claimed_by,j.value ORDER BY wins DESC`).all(channel,channel);
    const flows = this.db.prepare(`SELECT s.flow,s.position,s.title,s.channel,t.status,t.claimed_by AS owner,
      (SELECT group_concat(dep.position+1) FROM flow_edges f JOIN workflow_steps dep ON dep.id=f.parent WHERE f.child=s.id) AS prerequisites,
      (SELECT budget/1e6 FROM flow_policy WHERE flow=s.flow) AS budget,
      (SELECT coalesce(sum(u.micros),0)/1e6 FROM workflow_steps n JOIN usage_events u ON n.id=u.task WHERE n.flow=s.flow) AS spent
      FROM workflow_steps s LEFT JOIN board_tasks t ON t.id=s.id
      WHERE s.flow IN (SELECT flow FROM workflow_steps WHERE position=0 AND (?='' OR channel=?)
        ORDER BY rowid DESC LIMIT 20) ORDER BY s.rowid DESC`).all(channel,channel);
    const models=this.db.prepare(`SELECT u.bot,coalesce(m.model,'—') model,sum(u.input+u.output) tokens,
      sum(u.micros)/1e6 usd, count(*)-count(u.micros) unpriced, sum(u.estimated) estimated,
      sum(u.micros)*1.0/nullif(sum(CASE WHEN u.micros IS NOT NULL THEN u.input+u.output END),0) perMillion
      FROM usage_events u JOIN board_tasks t ON t.id=u.task LEFT JOIN usage_models m ON u.bot=m.bot AND u.event_id=m.event_id
      WHERE u.at>=? AND u.at<? AND (?='' OR t.channel=?) GROUP BY u.bot,m.model ORDER BY usd DESC`).all(start,end,channel,channel);
    const warnings=this.db.prepare(`WITH active AS (SELECT * FROM board_tasks WHERE status IN ('claimed','in_progress')
        AND (?='' OR channel=?))
      SELECT a.id,a.claimed_by bot,
      (unixepoch(a.updated_at)+60*coalesce(r.minutes,30)<=unixepoch('now')) stale,
      EXISTS(SELECT 1 FROM active b WHERE a.channel=b.channel AND b.id<>a.id
        AND lower(trim(b.title))=lower(trim(a.title))) duplicate
      FROM active a LEFT JOIN task_routes r ON r.task_id=a.id
      WHERE NOT EXISTS(SELECT 1 FROM rescue_holds WHERE task=a.id) AND (stale OR duplicate)
      LIMIT 100`).all(channel,channel);
    const dailyRanks=this.db.prepare(`WITH done AS (
       SELECT DISTINCT t.id,t.title,t.claimed_by bot,t.result_summary result
       FROM board_tasks t WHERE t.status='done' AND t.completed_at>=? AND t.completed_at<?
       AND t.claimed_by IS NOT NULL AND (?='' OR t.channel=?)
    ), cost AS (
       SELECT task,sum(micros) micros FROM usage_events GROUP BY task HAVING count(*)=count(micros)
    )
    SELECT d.bot,count(*) delivered,CASE WHEN count(*)=count(c.micros) THEN avg(c.micros)/1e6 END perTask
    FROM done d LEFT JOIN cost c ON c.task=d.id GROUP BY d.bot ORDER BY delivered DESC,d.bot`)
      .all(start,end,channel,channel);
    const spikes=this.db.prepare(`WITH spend AS (
        SELECT u.bot,substr(u.at,1,10) d,sum(u.micros)/1e6 cost FROM usage_events u
        JOIN board_tasks t ON t.id=u.task WHERE u.at>=date(?,'-7 days') AND u.at<? AND u.micros IS NOT NULL
        AND (?='' OR t.channel=?) GROUP BY u.bot,d)
      SELECT bot, max(CASE WHEN d=? THEN cost END) today,avg(CASE WHEN d<? THEN cost END) baseline
      FROM spend GROUP BY bot HAVING count(*)>=3 AND today>2*baseline AND today>0`).all(start,end,channel,channel,day,day);
    return { day, channel, dailyRanks, benchmarks:this.benchmarks(end,channel), usage, models, warnings, spikes, events, totals, people, skills, flows,
      projects: this.db.prepare('SELECT DISTINCT channel FROM board_tasks ORDER BY channel').all() };
  }
}
