'use strict';
module.exports = {
  prefix: 'zovoFlutterTrace',
  triesKey: 'zovoFlutterTrace.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditFlutterTrace', title: 'Audit Flutter trace', command: 'zovoFlutterTrace.auditFlutterTrace' },
    { id: 'diffFlutterTrace', title: 'Compare two Flutter traces', command: 'zovoFlutterTrace.diffFlutterTrace' },
    { id: 'exportFlutterTraceInventory', title: 'Export Flutter trace inventory', command: 'zovoFlutterTrace.exportFlutterTraceInventory' },
  ],
};
