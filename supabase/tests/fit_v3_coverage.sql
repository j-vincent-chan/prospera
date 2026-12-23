do $$
declare today date:='2026-12-22'; d record;
begin
 select * into d from funding_window('posted',false,'2028-05-01','2026-06-01','2028-05-02','[{"due":"2026-06-01","kind":"new"},{"due":"2027-01-01","kind":"renewal"},{"due":"2027-02-01","kind":"new"}]',null,today);
 assert d.availability='open' and d.current_due='2027-02-01';
 assert (select availability='closed' from funding_window('posted',false,'2027-02-01',null,'2026-08-01',null,null,today));
 assert (select availability='review' from funding_window('posted',false,'2027-02-01','2026-11-01',null,'[{"due":"2026-11-01"}]',null,today));
 assert (select availability='closed' from funding_window('posted',false,null,null,null,null,'Opportunity is Archived',today));
 assert (select availability='open' from funding_window('posted',false,null,null,null,null,'Proposals accepted anytime',today));
 assert (select availability='review' from funding_window('posted',false,null,null,null,null,null,today));
 assert (select availability='forecasted' from funding_window('forecasted',true,today,null,null,null,null,today));
 assert (select availability='open' from funding_window('posted',false,today,null,null,null,null,today));
end $$;
do $$
declare
 p uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); t text:=repeat('c',24); key text:=p||'/'||o||'/'||t;
 direct jsonb:=jsonb_build_object('mode','direct','model','Claude Opus','token',t,'inputTokens',null,'outputTokens',null,'answer',jsonb_build_object('grade','Poor','eligibility','unknown'));
begin
 insert into funding_opportunities(id,title,close_date,opportunity_number) values(o,'New program',current_date+10,'F-2026');
 insert into investigators(id) values(p);
 insert into fit_v3_browser_backlog(opportunity_id) values(o);
 insert into fit_v3_jobs(investigator_id,opportunity_id,token,initial,priority) values(p,o,t,false,true);
 assert not exists(select from fit_v3_next where job_key=key);
 perform fit_v3_browser_publish(o,jsonb_build_array(jsonb_build_object('opportunity_id',o,'investigator_id',p,'token',t,'run',direct,'citations','{}'::jsonb,'screening','{"checks":[{}],"status":"Likely eligible","source":"browser"}'::jsonb)));
 assert exists(select from fit_v3_jobs where opportunity_id=o and initial and active and run is not null);
 assert not exists(select from fit_v3_next where job_key=key);
 update funding_opportunities set expiration_date=current_date-1 where id=o;
 assert not exists(select from fit_v3_recommendations where opportunity_id=o);
end $$;
do $$
declare o uuid:=gen_random_uuid();
begin
 insert into funding_opportunities(id,agency_code,guide_source,guide_sections,title,close_date,opportunity_number)
 values(o,'NSF','landing_page','[{"text":"Program PD is currently waiting for a new publication."}]',
 'Suspended program',current_date+21,'PD-example');
 assert exists(select from funding_catalog where id=o and availability='closed' and current_due is null);
 update funding_opportunities set guide_sections='[{"text":"New call"}]' where id=o;
 assert exists(select from funding_catalog where id=o and availability='open');
end $$;
do $$
declare o uuid:=gen_random_uuid();
begin
 insert into funding_opportunities(id,title,opportunity_number,raw_payload_json)
 values(o,'Administrative','RFA-GG-18-000','{"summary":{"summary_description":"<p>Submit application as necessary for Type 6 Applications.</p>"}}');
 assert exists(select from funding_catalog where id=o and availability='closed');
 update funding_opportunities set raw_payload_json=null where id=o;
 insert into funding_window_checks(opportunity_id,finding,reason,source_url)
 values(o,'rolling','Full notice accepts rolling proposals','https://www.grants.gov');
 assert exists(select from funding_catalog where id=o and availability='open' and current_due is null);
 update funding_opportunities set source_updated_at=now() where id=o;
 assert exists(select from funding_catalog where id=o and availability='review');
end $$;
