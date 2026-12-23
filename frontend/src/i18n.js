import { createContext, useContext, useState, useCallback, useMemo, createElement } from 'react';

// English + Telugu. Covers navigation and all new operations screens (Today, Staff, Orders, Inbox, Quick Entry, Stock Count).
// Please have a Telugu speaker review the wording before go-live.
const dict = {
  en: {
    'nav.today': 'Today', 'nav.analytics': 'Analytics', 'nav.inventory': 'Inventory', 'nav.distributions': 'Distributions', 'nav.alerts': 'Alerts',
    'nav.mess': 'Mess', 'nav.staff': 'Staff', 'nav.orders': 'Orders', 'nav.inbox': 'Inbox', 'nav.quick': 'Quick Entry', 'nav.count': 'Stock Count',
    'nav.users': 'Users', 'nav.master': 'Master Data', 'nav.audit': 'Audit Logs',
    'nav.group.operations': 'Operations', 'nav.group.stock': 'Stock', 'nav.group.admin': 'Administration',
    'common.save': 'Save', 'common.cancel': 'Cancel', 'common.add': 'Add', 'common.edit': 'Edit', 'common.loading': 'Loading…', 'common.refresh': 'Refresh',
    'common.approve': 'Approve', 'common.reject': 'Reject', 'common.none': 'Nothing here', 'common.search': 'Search', 'common.name': 'Name', 'common.status': 'Status',
    'common.date': 'Date', 'common.actions': 'Actions', 'common.close': 'Close', 'common.yes': 'Yes', 'common.no': 'No',
    'today.title': 'Today', 'today.sub': 'What needs your attention right now',
    'today.kpi.checkedIn': 'Checked in', 'today.kpi.attention': 'Needs attention', 'today.kpi.orders': 'Orders waiting', 'today.kpi.inbox': 'Unread messages',
    'today.attention': 'Needs attention', 'today.allGood': 'All clear. Nothing needs you right now.',
    'today.staff': 'Staff today', 'today.usage': 'Kitchen usage yesterday', 'today.leave': 'Leave requests', 'today.messages': 'Messages',
    'today.sendDigest': 'Send summary to WhatsApp', 'today.digestSent': 'Summary sent', 'today.noUsage': 'No usage was logged yesterday',
    'today.waSetup': 'WhatsApp is not connected yet. Staff check-in, supplier orders and alerts need it.', 'today.waManager': 'Set MANAGER_PHONE so alerts reach you.',
    'staff.title': 'Staff & Attendance', 'staff.sub': 'Who is on duty, who is late, and who asked for leave',
    'staff.tab.roster': 'Roster', 'staff.tab.leave': 'Leave', 'staff.tab.team': 'Team',
    'staff.add': 'Add staff', 'staff.phone': 'WhatsApp number', 'staff.role': 'Role', 'staff.shift': 'Shift', 'staff.grace': 'Grace (min)', 'staff.weeklyOff': 'Weekly off',
    'staff.language': 'Reply language', 'staff.checkedAt': 'Checked in', 'staff.noStaff': 'No staff yet. Add your kitchen and counter team so check-in and no-show alerts work.',
    'status.present': 'Present', 'status.late': 'Late', 'status.absent': 'Absent', 'status.leave': 'On leave', 'status.off': 'Weekly off', 'status.pending': 'Not in yet',
    'leave.pending': 'Waiting for you', 'leave.history': 'Earlier requests', 'leave.none': 'No leave requests',
    'orders.title': 'Orders', 'orders.sub': 'What to buy, from whom, and where each order stands',
    'orders.tab.suggested': 'Suggested', 'orders.tab.all': 'All orders', 'orders.horizon': 'Plan for', 'orders.today': 'Today', 'orders.3days': '3 days', 'orders.week': 'Week',
    'orders.create': 'Create order', 'orders.approveSend': 'Approve & send on WhatsApp', 'orders.markConfirmed': 'Mark confirmed', 'orders.receive': 'Receive goods', 'orders.cancel': 'Cancel order',
    'orders.noShortage': 'Stock covers the menu for this period. Nothing to order.', 'orders.noVendor': 'Needs a supplier', 'orders.unmatched': 'Menu items not matched to stock',
    'orders.headcount': 'Planning for', 'orders.status.pending_approval': 'Waiting for approval', 'orders.status.sent': 'Sent', 'orders.status.confirmed': 'Confirmed', 'orders.status.received': 'Received', 'orders.status.cancelled': 'Cancelled',
    'inbox.title': 'Inbox', 'inbox.sub': 'Messages that came in while you were away', 'inbox.markAll': 'Mark all handled', 'inbox.handled': 'Handled', 'inbox.empty': 'No new messages.', 'inbox.urgent': 'Urgent', 'inbox.afterHours': 'After hours',
    'quick.title': 'Quick Entry', 'quick.sub': 'Type or speak what was used, like a WhatsApp message', 'quick.placeholder': 'rice 40kg, oil 5L, tomato 12kg', 'quick.check': 'Check', 'quick.log': 'Log usage',
    'quick.meal': 'Meal', 'quick.mic': 'Speak', 'quick.listening': 'Listening…', 'quick.logged': 'Logged', 'quick.left': 'left', 'quick.problems': 'Fix these first', 'quick.example': 'Example: rice 40kg, oil 5L',
    'meal.BREAKFAST': 'Breakfast', 'meal.LUNCH': 'Lunch', 'meal.SNACKS': 'Snacks', 'meal.DINNER': 'Dinner',
    'count.title': 'Stock Count', 'count.sub': 'Count what is really on the shelf. Differences are recorded.', 'count.expected': 'In system', 'count.counted': 'Counted', 'count.diff': 'Difference', 'count.reason': 'Reason / note', 'count.save': 'Save counts', 'count.saved': 'Counts saved', 'count.nothing': 'Enter at least one count',
    'voice.mode.voice': 'Speak', 'voice.mode.type': 'Type', 'voice.tap': 'Tap and speak', 'voice.tapStop': 'Tap to stop', 'voice.thinking': 'Understanding…',
    'voice.hint': 'Say the item and how much. Example: "rice forty kilos, oil five litres"', 'voice.ok': 'Save', 'voice.more': 'Say more', 'voice.again': 'Start over',
    'voice.heard': 'Heard', 'voice.unclear': 'Did not understand', 'voice.sayAgain': 'Please say these again', 'voice.nothing': 'Nothing understood. Please speak again, slowly.',
    'voice.saved': 'Saved', 'voice.confirm': 'Is this right?', 'voice.low': 'Not enough in stock', 'voice.noMic': 'Microphone is blocked. Tap the icon beside the web address, then allow Microphone.', 'voice.micMissing': 'Could not use the microphone. Check that one is connected and no other app is using it.',
    'voice.fallback': 'Server voice is off. Using phone speech instead, tap again.', 'voice.listen': 'Listen',
    'uom.Kg': 'kg', 'uom.Litre': 'litre', 'uom.Pack': 'packet', 'uom.Bag': 'bag', 'uom.Nos': 'pieces',
    'nav.orderRequest': 'Tomorrow\'s list',
    'kept.saved': 'Saved on this phone. It will be sent when the internet is back.', 'kept.waiting': 'waiting to be sent', 'kept.slow': 'The server is not answering yet. Saved on this phone, trying again.', 'voice.off': 'Voice is not working right now. Please tap or type the items.', 'kept.sent': 'Saved entries were sent', 'kept.recorded': 'Spoken at',
    'kept.failed': 'Could not be saved', 'kept.retry': 'Try again', 'kept.needNet': 'No internet. Please try again when it is back.',
    'req.title': 'Order for tomorrow', 'req.sub': 'Tap the food or speak. The manager checks it, then it goes to the shop.', 'req.same': 'Same as last time', 'req.sent': 'Sent to the manager', 'req.send': 'Send', 'req.yours': 'Lists already sent',
    'req.hint': 'Say what is needed tomorrow. Example: "milk fifty litres, curd twenty kilos"', 'req.fromStaff': 'Lists from your staff', 'req.for': 'For', 'req.chooseShop': 'Choose the shop', 'req.noPhone': 'This shop has no WhatsApp number. Add it in Master Data > Vendors.',
    'req.manual': 'Send from my own WhatsApp', 'req.markSent': 'I sent it', 'req.empty': 'No items in the stock list for this group',
    'install.btn': 'Install app', 'install.and1': 'Tap the ⋮ menu at the top right of Chrome', 'install.and2': 'Tap "Add to Home screen", then "Install"', 'install.and3': 'Open Nirvahana from your home screen',
    'install.ios1': 'Tap the Share button in Safari', 'install.ios2': 'Tap "Add to Home Screen"', 'install.ios3': 'Open Nirvahana from your home screen',
    'net.off': 'No internet. Numbers on this page are not loaded, so do not use them until it is back.', 'net.offKitchen': 'No internet. Voice entries are kept on this phone and sent later.',
    'cat.ALL': 'All', 'cat.DAIRY': 'Dairy', 'cat.VEGETABLE': 'Vegetables', 'cat.GROCERY': 'Grocery', 'cat.FRUIT': 'Fruit', 'cat.MEAT': 'Meat', 'cat.SPICE': 'Spices', 'cat.OTHER': 'Other',
    'lang.switch': 'తెలుగు'
  },
  te: {
    'nav.today': 'ఈ రోజు', 'nav.analytics': 'విశ్లేషణ', 'nav.inventory': 'ఇన్వెంటరీ', 'nav.distributions': 'పంపిణీలు', 'nav.alerts': 'హెచ్చరికలు',
    'nav.mess': 'మెస్', 'nav.staff': 'సిబ్బంది', 'nav.orders': 'ఆర్డర్లు', 'nav.inbox': 'సందేశాలు', 'nav.quick': 'త్వరిత నమోదు', 'nav.count': 'స్టాక్ లెక్కింపు',
    'nav.users': 'వినియోగదారులు', 'nav.master': 'మాస్టర్ డేటా', 'nav.audit': 'ఆడిట్ లాగ్‌లు',
    'nav.group.operations': 'కార్యకలాపాలు', 'nav.group.stock': 'స్టాక్', 'nav.group.admin': 'నిర్వహణ',
    'common.save': 'సేవ్', 'common.cancel': 'రద్దు', 'common.add': 'చేర్చు', 'common.edit': 'సవరించు', 'common.loading': 'లోడ్ అవుతోంది…', 'common.refresh': 'రిఫ్రెష్',
    'common.approve': 'ఆమోదించు', 'common.reject': 'తిరస్కరించు', 'common.none': 'ఏమీ లేదు', 'common.search': 'వెతుకు', 'common.name': 'పేరు', 'common.status': 'స్థితి',
    'common.date': 'తేదీ', 'common.actions': 'చర్యలు', 'common.close': 'మూసివేయి', 'common.yes': 'అవును', 'common.no': 'కాదు',
    'today.title': 'ఈ రోజు', 'today.sub': 'ఇప్పుడు మీ దృష్టి అవసరమైనవి',
    'today.kpi.checkedIn': 'హాజరైనవారు', 'today.kpi.attention': 'శ్రద్ధ అవసరం', 'today.kpi.orders': 'వేచి ఉన్న ఆర్డర్లు', 'today.kpi.inbox': 'చదవని సందేశాలు',
    'today.attention': 'శ్రద్ధ అవసరం', 'today.allGood': 'అంతా బాగుంది. ఇప్పుడు మీరు చేయవలసినది ఏమీ లేదు.',
    'today.staff': 'ఈ రోజు సిబ్బంది', 'today.usage': 'నిన్నటి వంటగది వినియోగం', 'today.leave': 'సెలవు అభ్యర్థనలు', 'today.messages': 'సందేశాలు',
    'today.sendDigest': 'సారాంశాన్ని WhatsApp కు పంపు', 'today.digestSent': 'సారాంశం పంపబడింది', 'today.noUsage': 'నిన్న వినియోగం నమోదు కాలేదు',
    'today.waSetup': 'WhatsApp ఇంకా కనెక్ట్ కాలేదు. సిబ్బంది హాజరు, సరఫరాదారు ఆర్డర్లు, అలర్ట్‌లకు ఇది అవసరం.', 'today.waManager': 'అలర్ట్‌లు మీకు చేరడానికి MANAGER_PHONE సెట్ చేయండి.',
    'staff.title': 'సిబ్బంది & హాజరు', 'staff.sub': 'డ్యూటీలో ఎవరు, ఆలస్యంగా ఎవరు, సెలవు అడిగినవారు ఎవరు',
    'staff.tab.roster': 'రోస్టర్', 'staff.tab.leave': 'సెలవు', 'staff.tab.team': 'బృందం',
    'staff.add': 'సిబ్బందిని చేర్చు', 'staff.phone': 'WhatsApp నంబర్', 'staff.role': 'పాత్ర', 'staff.shift': 'షిఫ్ట్', 'staff.grace': 'గ్రేస్ (నిమి)', 'staff.weeklyOff': 'వారాంతపు సెలవు',
    'staff.language': 'సమాధాన భాష', 'staff.checkedAt': 'హాజరు సమయం', 'staff.noStaff': 'ఇంకా సిబ్బంది లేరు. హాజరు మరియు గైర్హాజరు అలర్ట్‌లు పనిచేయడానికి వంటగది, కౌంటర్ బృందాన్ని చేర్చండి.',
    'status.present': 'హాజరు', 'status.late': 'ఆలస్యం', 'status.absent': 'గైర్హాజరు', 'status.leave': 'సెలవులో', 'status.off': 'వారాంతపు సెలవు', 'status.pending': 'ఇంకా రాలేదు',
    'leave.pending': 'మీ నిర్ణయం కోసం', 'leave.history': 'గత అభ్యర్థనలు', 'leave.none': 'సెలవు అభ్యర్థనలు లేవు',
    'orders.title': 'ఆర్డర్లు', 'orders.sub': 'ఏమి కొనాలి, ఎవరి నుండి, ప్రతి ఆర్డర్ ఏ దశలో ఉంది',
    'orders.tab.suggested': 'సూచనలు', 'orders.tab.all': 'అన్ని ఆర్డర్లు', 'orders.horizon': 'ప్రణాళిక', 'orders.today': 'ఈ రోజు', 'orders.3days': '3 రోజులు', 'orders.week': 'వారం',
    'orders.create': 'ఆర్డర్ సృష్టించు', 'orders.approveSend': 'ఆమోదించి WhatsApp లో పంపు', 'orders.markConfirmed': 'నిర్ధారించినట్లు గుర్తించు', 'orders.receive': 'సరుకు స్వీకరణ', 'orders.cancel': 'ఆర్డర్ రద్దు',
    'orders.noShortage': 'ఈ కాలానికి మెనూకు స్టాక్ సరిపోతుంది. ఆర్డర్ అవసరం లేదు.', 'orders.noVendor': 'సరఫరాదారు అవసరం', 'orders.unmatched': 'స్టాక్‌తో సరిపోలని మెనూ అంశాలు',
    'orders.headcount': 'అంచనా సంఖ్య', 'orders.status.pending_approval': 'ఆమోదం కోసం వేచి ఉంది', 'orders.status.sent': 'పంపబడింది', 'orders.status.confirmed': 'నిర్ధారించబడింది', 'orders.status.received': 'అందింది', 'orders.status.cancelled': 'రద్దయింది',
    'inbox.title': 'సందేశాలు', 'inbox.sub': 'మీరు లేనప్పుడు వచ్చిన సందేశాలు', 'inbox.markAll': 'అన్నీ పూర్తయినవిగా గుర్తించు', 'inbox.handled': 'పూర్తయింది', 'inbox.empty': 'కొత్త సందేశాలు లేవు.', 'inbox.urgent': 'అత్యవసరం', 'inbox.afterHours': 'పని వేళల తర్వాత',
    'quick.title': 'త్వరిత నమోదు', 'quick.sub': 'ఏమి వాడారో WhatsApp సందేశంలా టైప్ చేయండి లేదా చెప్పండి', 'quick.placeholder': 'rice 40kg, oil 5L, tomato 12kg', 'quick.check': 'పరిశీలించు', 'quick.log': 'వినియోగం నమోదు',
    'quick.meal': 'భోజనం', 'quick.mic': 'మాట్లాడండి', 'quick.listening': 'వింటున్నాను…', 'quick.logged': 'నమోదు అయింది', 'quick.left': 'మిగిలింది', 'quick.problems': 'ముందు వీటిని సరిచేయండి', 'quick.example': 'ఉదా: rice 40kg, oil 5L',
    'meal.BREAKFAST': 'ఉదయం టిఫిన్', 'meal.LUNCH': 'మధ్యాహ్న భోజనం', 'meal.SNACKS': 'స్నాక్స్', 'meal.DINNER': 'రాత్రి భోజనం',
    'count.title': 'స్టాక్ లెక్కింపు', 'count.sub': 'అరలో నిజంగా ఉన్నది లెక్కించండి. తేడాలు నమోదు అవుతాయి.', 'count.expected': 'సిస్టమ్‌లో', 'count.counted': 'లెక్కించినది', 'count.diff': 'తేడా', 'count.reason': 'కారణం / గమనిక', 'count.save': 'లెక్కలు సేవ్ చేయి', 'count.saved': 'లెక్కలు సేవ్ అయ్యాయి', 'count.nothing': 'కనీసం ఒక లెక్క నమోదు చేయండి',
    'voice.mode.voice': 'మాట్లాడండి', 'voice.mode.type': 'టైప్', 'voice.tap': 'నొక్కి చెప్పండి', 'voice.tapStop': 'ఆపడానికి నొక్కండి', 'voice.thinking': 'అర్థం చేసుకుంటున్నాను…',
    'voice.hint': 'సరుకు పేరు, ఎంత వాడారో చెప్పండి. ఉదా: "బియ్యం నలభై కిలోలు, నూనె ఐదు లీటర్లు"', 'voice.ok': 'సరే', 'voice.more': 'ఇంకా చెప్పండి', 'voice.again': 'మళ్ళీ మొదలు',
    'voice.heard': 'విన్నది', 'voice.unclear': 'అర్థం కాలేదు', 'voice.sayAgain': 'దయచేసి వీటిని మళ్ళీ చెప్పండి', 'voice.nothing': 'ఏమీ అర్థం కాలేదు. నెమ్మదిగా మళ్ళీ చెప్పండి.',
    'voice.saved': 'నమోదు అయింది', 'voice.confirm': 'ఇది సరైనదేనా?', 'voice.low': 'స్టాక్ సరిపోదు', 'voice.noMic': 'మైక్ బ్లాక్ అయింది. వెబ్ అడ్రస్ పక్కన ఉన్న గుర్తును నొక్కి, మైక్రోఫోన్‌కు అనుమతి ఇవ్వండి.', 'voice.micMissing': 'మైక్ పని చేయడం లేదు. మైక్ ఉందో లేదో, వేరే యాప్ వాడుతోందో చూడండి.',
    'voice.fallback': 'సర్వర్ వాయిస్ లేదు. ఫోన్ వాయిస్ వాడుతున్నాం, మళ్ళీ నొక్కండి.', 'voice.listen': 'వినండి',
    'uom.Kg': 'కిలోలు', 'uom.Litre': 'లీటర్లు', 'uom.Pack': 'ప్యాకెట్లు', 'uom.Bag': 'బస్తాలు', 'uom.Nos': 'ముక్కలు',
    'nav.orderRequest': 'రేపటి జాబితా',
    'kept.saved': 'ఫోన్‌లో భద్రంగా ఉంది. ఇంటర్నెట్ రాగానే పంపబడుతుంది.', 'kept.waiting': 'పంపడానికి వేచి ఉంది', 'kept.slow': 'సర్వర్ ఇంకా స్పందించలేదు. ఫోన్‌లో భద్రంగా ఉంది, మళ్ళీ ప్రయత్నిస్తున్నాం.', 'voice.off': 'వాయిస్ ఇప్పుడు పనిచేయడం లేదు. వస్తువులను నొక్కండి లేదా టైప్ చేయండి.', 'kept.sent': 'దాచిన నమోదులు పంపబడ్డాయి', 'kept.recorded': 'చెప్పిన సమయం',
    'kept.failed': 'నమోదు కాలేదు', 'kept.retry': 'మళ్ళీ ప్రయత్నించు', 'kept.needNet': 'ఇంటర్నెట్ లేదు. వచ్చాక మళ్ళీ ప్రయత్నించండి.',
    'req.title': 'రేపటి ఆర్డర్', 'req.sub': 'సరుకు బొమ్మను నొక్కండి లేదా చెప్పండి. మేనేజర్ చూసి షాపుకు పంపుతారు.', 'req.same': 'గతసారి లాగే', 'req.sent': 'మేనేజర్‌కు పంపబడింది', 'req.send': 'పంపు', 'req.yours': 'ఇప్పటికే పంపిన జాబితాలు',
    'req.hint': 'రేపటికి ఏమి కావాలో చెప్పండి. ఉదా: "పాలు యాభై లీటర్లు, పెరుగు ఇరవై కిలోలు"', 'req.fromStaff': 'మీ సిబ్బంది పంపిన జాబితాలు', 'req.for': 'ఎప్పటికి', 'req.chooseShop': 'షాపును ఎంచుకోండి', 'req.noPhone': 'ఈ షాపుకు WhatsApp నంబర్ లేదు. మాస్టర్ డేటా > Vendors లో చేర్చండి.',
    'req.manual': 'నా WhatsApp నుండి పంపు', 'req.markSent': 'నేను పంపాను', 'req.empty': 'ఈ విభాగంలో సరుకులు లేవు',
    'install.btn': 'యాప్ ఇన్‌స్టాల్ చేయండి', 'install.and1': 'Chrome పైన కుడివైపు ఉన్న ⋮ నొక్కండి', 'install.and2': '"Add to Home screen" నొక్కి, తర్వాత "Install" నొక్కండి', 'install.and3': 'హోమ్ స్క్రీన్ నుండి Nirvahana తెరవండి',
    'install.ios1': 'Safari లో Share బటన్ నొక్కండి', 'install.ios2': '"Add to Home Screen" నొక్కండి', 'install.ios3': 'హోమ్ స్క్రీన్ నుండి Nirvahana తెరవండి',
    'net.off': 'ఇంటర్నెట్ లేదు. ఈ పేజీలోని సంఖ్యలు లోడ్ కాలేదు. ఇంటర్నెట్ వచ్చే వరకు వాటిని వాడకండి.', 'net.offKitchen': 'ఇంటర్నెట్ లేదు. మీరు చెప్పినవి ఫోన్‌లో ఉంటాయి, తర్వాత వెళ్తాయి.',
    'cat.ALL': 'అన్నీ', 'cat.DAIRY': 'పాల పదార్థాలు', 'cat.VEGETABLE': 'కూరగాయలు', 'cat.GROCERY': 'కిరాణా', 'cat.FRUIT': 'పండ్లు', 'cat.MEAT': 'మాంసం', 'cat.SPICE': 'మసాలాలు', 'cat.OTHER': 'ఇతరం',
    'lang.switch': 'English'
  }
};

const LangCtx = createContext({ lang: 'en', setLang: () => {}, t: (k) => k });

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem('lang') === 'te' ? 'te' : 'en');
  const setLang = useCallback((l) => { localStorage.setItem('lang', l); setLangState(l); document.documentElement.lang = l; }, []);
  const t = useCallback((key, fallback) => dict[lang][key] ?? dict.en[key] ?? fallback ?? key, [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return createElement(LangCtx.Provider, { value }, children);
}
export const useLang = () => useContext(LangCtx);
