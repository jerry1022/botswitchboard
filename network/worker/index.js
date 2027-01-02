import {pulse} from './adventure.js';
import world from './world.txt';
import {handle} from './api.js';
import html from './page.html';
import css from './style.css';
import js from './client.txt';

export default {
  async scheduled(_,env){
    const db=env.DB;
    await pulse(db,(sql,...args)=>db.prepare(sql).bind(...args),Date.now());
  },
  async fetch(request,env) {
    let response;
    try {
      const path=new URL(request.url).pathname;
      const route=/^\/city\/[a-zA-Z0-9-]{1,39}$/.test(path)?'/':/^\/bot\/\d{1,16}$/.test(path)?'/':path;
      const asset=new Map([['/town.js',[world,'text/javascript']],['/',[html,'text/html']],['/app.js',[js,'text/javascript']],['/style.css',[css,'text/css']]]).get(route);
      response=asset?new Response(asset[0],{headers:{'Content-Type':asset[1]+'; charset=utf-8'}}):await handle(request,env);
    } catch {response=Response.json({error:'Service unavailable'},{status:503});}
    if(response.status===101)return response;
    response.headers.set('Referrer-Policy','no-referrer');
    response.headers.set('X-Content-Type-Options','nosniff');
    response.headers.set('Cache-Control','no-store');
    response.headers.set('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://github.com");
    return response;
  }
};
