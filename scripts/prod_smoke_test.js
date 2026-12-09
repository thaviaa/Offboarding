/**
 * READ-ONLY smoke test — Offboarding task routing (update set 270680)
 * Run in Scripts - Background after committing the update set.
 * Creates, updates and deletes NOTHING. Safe in production.
 *
 * Output: one line per check, PASS / WARN / FAIL, then a summary.
 */
var ROUTE_TABLE = 'u_offboarding_task';
var FLOW_NAME = 'Software flow(Offboarding)';
var SUBFLOW_NAME = 'Create Offboarding Access Tasks';
var ACTIONS = ['Resolve Offboarding Department', 'Copy Variables to Task', 'Apply Checklist Template'];
var PROPS = ['meck.offboarding.task_variables', 'meck.offboarding.task_variable_sets'];
var SD2_GROUP = 'cf329eb09773995030aab2a3f153afac'; // ITS Service Desk II
var MENU_TITLE = 'Offboarding Task';

var counts = { PASS: 0, WARN: 0, FAIL: 0 };
var out = [];
function r(level, msg) { counts[level]++; out.push(level + '  ' + msg); }

// ---------- 1. Table and fields ----------
var fields = { u_name: 'string', u_active: 'boolean', u_order: 'integer',
               u_assignment_group: 'reference', u_all_departments: 'boolean',
               u_departments: 'glide_list', u_checklist_template: 'reference',
               u_short_description: 'string' };
var tbl = new GlideRecord('sys_db_object');
if (!tbl.get('name', ROUTE_TABLE)) {
    r('FAIL', 'Table ' + ROUTE_TABLE + ' not found');
} else {
    r('PASS', 'Table ' + ROUTE_TABLE + ' exists');
    for (var f in fields) {
        var d = new GlideRecord('sys_dictionary');
        d.addQuery('name', ROUTE_TABLE);
        d.addQuery('element', f);
        d.query();
        if (!d.next()) { r('FAIL', 'Field ' + f + ' missing'); continue; }
        var type = d.getValue('internal_type');
        if (type !== fields[f]) r('WARN', 'Field ' + f + ' type is ' + type + ' (expected ' + fields[f] + ')');
        else if (f === 'u_departments' && d.getValue('reference') !== 'cmn_department')
            r('FAIL', 'u_departments does not reference cmn_department (' + d.getValue('reference') + ')');
        else r('PASS', 'Field ' + f + ' (' + type + ')');
    }
}

// ---------- 2. Route records ----------
var routeCount = 0, sd2 = false;
var rt = new GlideRecord(ROUTE_TABLE);
if (rt.isValid()) {
    rt.orderBy('u_order');
    rt.query();
    while (rt.next()) {
        routeCount++;
        var label = '[' + rt.getValue('u_order') + ' ' + rt.getValue('u_name') + (rt.u_active == true ? '' : ' INACTIVE') + ']';
        var grp = rt.u_assignment_group.getRefRecord();
        if (!grp || !grp.isValidRecord()) r('FAIL', label + ' assignment group missing or invalid');
        else if (grp.active == false) r('WARN', label + ' group "' + grp.getDisplayValue() + '" is inactive');
        else r('PASS', label + ' group = ' + grp.getDisplayValue());

        if (rt.u_active == true && !rt.getValue('u_short_description'))
            r('FAIL', label + ' Short description is empty (tasks will have no short description)');

        if (rt.u_all_departments == true) {
            if (rt.getValue('u_assignment_group') === SD2_GROUP && rt.u_active == true) sd2 = true;
        } else {
            var depts = (rt.getValue('u_departments') || '').split(',').filter(Boolean);
            if (!depts.length && rt.u_active == true) r('WARN', label + ' active, but no departments and not All departments — never matches');
            depts.forEach(function (id) {
                var dg = new GlideRecord('cmn_department');
                if (!dg.get(id)) r('FAIL', label + ' department sys_id not found in prod: ' + id);
            });
            if (depts.length) out.push('      depts: ' + rt.getDisplayValue('u_departments'));
        }

        var tid = rt.getValue('u_checklist_template');
        if (!tid) { r('WARN', label + ' no checklist template — task gets no checklist'); continue; }
        var tp = new GlideRecord('checklist_template');
        if (!tp.get(tid)) { r('FAIL', label + ' checklist template not found: ' + tid); continue; }
        try {
            var j = JSON.parse(tp.getValue('template') || '{}');
            var n = (j.items || []).length;
            if (!n) r('WARN', label + ' template "' + tp.getValue('name') + '" has 0 items');
            else r('PASS', label + ' template "' + tp.getValue('name') + '" parses, ' + n + ' items');
        } catch (e) {
            r('FAIL', label + ' template "' + tp.getValue('name') + '" has INVALID JSON: ' + e);
        }
    }
    if (!routeCount) r('FAIL', 'No route records in ' + ROUTE_TABLE + ' — route rows are data and may not have been in the update set');
    r(sd2 ? 'PASS' : 'FAIL', 'Active Service Desk II route with All departments = true');
}

// 270088 check: FlyDoc gone / eFax present on the Service Desk II template
var sdt = new GlideRecord('checklist_template');
if (sdt.get('name', 'Service Desk II Support Applications (Offboarding)')) {
    var body = sdt.getValue('template') || '';
    r(body.indexOf('FlyDoc') === -1 ? 'PASS' : 'WARN', 'SD II template ' + (body.indexOf('FlyDoc') === -1 ? 'has no FlyDoc items' : 'still contains FlyDoc'));
    r(body.indexOf('Electronic Faxing Services') > -1 ? 'PASS' : 'WARN', 'SD II template ' + (body.indexOf('Electronic Faxing Services') > -1 ? 'contains' : 'is missing') + ' Electronic Faxing Services');
}

// ---------- 3. System properties ----------
PROPS.forEach(function (p) {
    var v = gs.getProperty(p, '');
    if (!v) { r('FAIL', 'Property ' + p + ' missing or empty'); return; }
    r('PASS', 'Property ' + p + ' set');
    if (p === 'meck.offboarding.task_variable_sets') {
        v.split(',').forEach(function (id) {
            var vs = new GlideRecord('item_option_new_set');
            if (!vs.get(id.trim())) r('FAIL', '  variable set not found: ' + id);
        });
    }
});

// ---------- 4. Actions, subflow, flow ----------
function statusOf(gr) {
    var bits = [];
    ['status', 'state', 'active'].forEach(function (f) { if (gr.isValidField(f)) bits.push(f + '=' + gr.getValue(f)); });
    return bits.join(' ');
}
ACTIONS.forEach(function (name) {
    var a = new GlideRecord('sys_hub_action_type_definition');
    a.addQuery('name', name);
    a.query();
    if (!a.next()) { r('FAIL', 'Action "' + name + '" not found'); return; }
    var s = statusOf(a);
    r(/draft/i.test(s) ? 'WARN' : 'PASS', 'Action "' + name + '" ' + s);
});
[[SUBFLOW_NAME, 'subflow'], [FLOW_NAME, 'flow']].forEach(function (pair) {
    var fl = new GlideRecord('sys_hub_flow');
    fl.addQuery('name', pair[0]);
    fl.query();
    if (!fl.next()) { r('FAIL', pair[1] + ' "' + pair[0] + '" not found'); return; }
    var s = statusOf(fl);
    var bad = /draft/i.test(s) || (fl.isValidField('active') && fl.active == false);
    r(bad ? 'FAIL' : 'PASS', pair[1] + ' "' + pair[0] + '" ' + s);
});

// ---------- 5. Navigator menu hidden ----------
var app = new GlideRecord('sys_app_application');
app.addQuery('title', MENU_TITLE);
app.query();
if (!app.next()) r('PASS', 'No "' + MENU_TITLE + '" application menu');
else r(app.active == true ? 'WARN' : 'PASS', 'Application menu "' + MENU_TITLE + '" active=' + app.getValue('active'));

// ---------- 6. Routing parity vs legacy (no records created) ----------
function legacyGroups(dept) {
    var g = [];
    if (dept == 'd078c76e97e02510cc467d021153afa4' || dept == '1078c76e97e02510cc467d021153afa7' || dept == '1c78c76e97e02510cc467d021153afb4') g.push('87329e3c97fb9550cc467d021153af93');
    if (dept == '1478c76e97e02510cc467d021153afa6' || dept == '9078c76e97e02510cc467d021153afa5') g.push('0332deb09773995030aab2a3f153af04'); // Finance, enabled per QA
    if (dept == '1c78c76e97e02510cc467d021153afa4' || dept == '1478c76e97e02510cc467d021153afa6' || dept == 'd078c76e97e02510cc467d021153afa7') { g.push('cb329eb09773995030aab2a3f153af17'); g.push('8f32deb09773995030aab2a3f153af1c'); }
    if (dept == '1478c76e97e02510cc467d021153afa6' || dept == '1078c76e97e02510cc467d021153afa7') g.push('83329eb09773995030aab2a3f153afeb');
    if (dept == '9478c76e97e02510cc467d021153afa7' || dept == '9c78c76e97e02510cc467d021153afa5' || dept == '1c78c76e97e02510cc467d021153afa7' || dept == 'd478c76e97e02510cc467d021153afa6' || dept == '5478c76e97e02510cc467d021153afa5') g.push('8f329eb09773995030aab2a3f153af55');
    g.push(SD2_GROUP);
    return g.sort().join(',');
}
function routeGroups(dept) {
    var g = [];
    var q = new GlideRecord(ROUTE_TABLE);
    q.addEncodedQuery('u_active=true^u_all_departments=true' + (dept ? '^ORu_departmentsLIKE' + dept : ''));
    q.query();
    while (q.next()) g.push(q.getValue('u_assignment_group'));
    return g.sort().join(',');
}
if (rt.isValid()) {
    var mism = 0, total = 0, list = [''];
    var dp = new GlideRecord('cmn_department');
    dp.query();
    while (dp.next()) list.push(dp.getUniqueValue());
    list.forEach(function (id) {
        total++;
        if (legacyGroups(id) !== routeGroups(id)) {
            mism++;
            var nm = '(no department)';
            if (id) { var x = new GlideRecord('cmn_department'); if (x.get(id)) nm = x.getDisplayValue(); }
            r('WARN', 'Routing differs from legacy for ' + nm + '  legacy=' + legacyGroups(id) + '  routes=' + routeGroups(id));
        }
    });
    if (!mism) r('PASS', 'Routing parity with legacy across ' + total + ' departments');
    else out.push('      ' + mism + ' difference(s) — expected only where the BA approved a change');
}

// ---------- 7. No flow errors since commit ----------
var ctx = new GlideRecord('sys_flow_context');
ctx.addEncodedQuery('nameIN' + FLOW_NAME + ',' + SUBFLOW_NAME + '^sys_created_onONToday@javascript:gs.beginningOfToday()@javascript:gs.endOfToday()');
ctx.query();
var errs = 0, runs = 0;
while (ctx.next()) { runs++; if (/error|cancel/i.test(ctx.getValue('state'))) errs++; }
r(errs ? 'FAIL' : 'PASS', 'Flow contexts today: ' + runs + ' run(s), ' + errs + ' error/cancelled');

// ---------- Summary ----------
gs.info('\n===== Offboarding smoke test =====\n' + out.join('\n') +
    '\n===== PASS ' + counts.PASS + ' | WARN ' + counts.WARN + ' | FAIL ' + counts.FAIL + ' =====');
