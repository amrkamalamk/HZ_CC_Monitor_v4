
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { UnifiedDataPoint, Alert, Region, GenesysCredentials, AgentPerformance, WrapUpData, BranchData, CallerData } from './types';
import { 
  GENESYS_ORG_DEFAULT, 
  GENESYS_REGION_DEFAULT, 
  MOS_THRESHOLD_DEFAULT, 
  POLLING_INTERVAL_MS,
  QUEUE_NAME_DEFAULT,
  DEFAULT_CLIENT_ID,
  DEFAULT_CLIENT_SECRET,
  DEFAULT_PROXY,
} from './constants';
import { fetchRealtimeMetrics, getQueueIdByName, clearToken } from './services/genesysService';
import { analyzeMOSPerformance } from './services/geminiService';
import MOSChart from './components/MOSChart';
import AgentPerformanceTable from './components/AgentPerformanceTable';
import UnifiedDashboardChart from './components/UnifiedDashboardChart';
import WrapUpChart from './components/WrapUpChart';
import BranchChart from './components/BranchChart';
import TopCallersChart from './components/TopCallersChart';
import AHTChart from './components/AHTChart';
import AgentsChart from './components/AgentsChart';

type TabType = 'interval' | 'daily';
type SubTabType = 'summary' | 'charts' | 'agents' | 'wrapup' | 'branches' | 'topcallers' | 'aiforensics';

const SimpleMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const sections = content.split('\n');
  return (
    <div className="space-y-4 text-sm leading-relaxed overflow-hidden text-slate-300">
      {sections.map((line, i) => {
        if (line.startsWith('## ')) {
          return <h3 key={i} className="text-base font-black text-indigo-300 mt-6 mb-2 uppercase tracking-widest">{line.replace('## ', '')}</h3>;
        }
        if (line.startsWith('- ')) {
          const parts = line.replace('- ', '').split(/(\*\*.*?\*\*)/);
          return (
            <div key={i} className="flex gap-2 ml-1 text-slate-200">
              <span className="text-indigo-400">•</span>
              <span>
                {parts.map((p, pi) => p.startsWith('**') ? <strong key={pi} className="font-bold text-white">{p.slice(2, -2)}</strong> : p)}
              </span>
            </div>
          );
        }
        if (!line.trim()) return null;
        const boldParts = line.split(/(\*\*.*?\*\*)/);
        return (
          <p key={i}>
            {boldParts.map((p, pi) => p.startsWith('**') ? <strong key={pi} className="font-bold text-white">{p.slice(2, -2)}</strong> : p)}
          </p>
        );
      })}
    </div>
  );
};

const KPIBox = ({ label, value, icon, color, bg = "bg-white dark:bg-slate-900" }: { label: string, value: string | number, icon: string, color: string, bg?: string }) => (
  <div className={`${bg} p-4 md:p-5 rounded-2xl md:rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm flex flex-col items-center text-center transition-transform hover:scale-[1.02]`}>
    <div className={`w-8 h-8 md:w-10 md:h-10 rounded-xl md:rounded-2xl flex items-center justify-center mb-2 ${bg.includes('white') ? 'bg-slate-50 dark:bg-slate-800' : 'bg-white/20'}`}>
      <i className={`fa-solid ${icon} ${color} text-xs md:text-sm`}></i>
    </div>
    <p className="text-[6px] md:text-[7px] font-black uppercase text-slate-400 mb-1 tracking-widest">{label}</p>
    <p className={`text-xs md:text-sm font-black tracking-tight truncate w-full ${color}`}>{value}</p>
  </div>
);

const App: React.FC = () => {
  const [creds, setCreds] = useState<GenesysCredentials | null>(null);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [actualRegion, setActualRegion] = useState<string | null>(null);
  const [unifiedHistory, setUnifiedHistory] = useState<UnifiedDataPoint[]>([]);
  const [agentStats, setAgentStats] = useState<AgentPerformance[]>([]);
  const [wrapUpData, setWrapUpData] = useState<WrapUpData[]>([]);
  const [branchData, setBranchData] = useState<BranchData[]>([]);
  const [topCallers, setTopCallers] = useState<CallerData[]>([]);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConfigOpen, setIsConfigOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('interval');
  const [activeSubTab, setActiveSubTab] = useState<SubTabType>('summary');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [dateTo, setDateTo] = useState(new Date().toISOString().split('T')[0]);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    return localStorage.getItem('theme') === 'dark' || (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
  });

  const pdfTemplateRef = useRef<HTMLDivElement>(null);

  const [formData, setFormData] = useState({
    clientId: DEFAULT_CLIENT_ID, clientSecret: DEFAULT_CLIENT_SECRET, orgName: GENESYS_ORG_DEFAULT,
    region: GENESYS_REGION_DEFAULT, queueName: QUEUE_NAME_DEFAULT, proxyUrl: DEFAULT_PROXY, threshold: MOS_THRESHOLD_DEFAULT,
  });

  useEffect(() => {
    const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true;
    setIsStandalone(isStandaloneMode);

    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
    document.body.style.backgroundColor = isDarkMode ? '#020617' : '#f8fafc';
  }, [isDarkMode]);

  const fetchData = useCallback(async () => {
    if (!creds || !activeQueueId || !actualRegion) return;
    setIsFetching(true);
    try {
      const data = await fetchRealtimeMetrics(creds, activeQueueId, actualRegion, selectedDate, activeTab === 'daily' ? dateTo : selectedDate);
      setUnifiedHistory(data.history || []);
      setAgentStats(data.agents || []);
      setWrapUpData(data.wrapUpData || []);
      setBranchData(data.branchData || []);
      setTopCallers(data.topCallers || []);
      setError(null);
    } catch (err: any) { setError(err.message); } finally { setIsFetching(false); }
  }, [creds, activeQueueId, actualRegion, selectedDate, dateTo, activeTab]);

  useEffect(() => {
    if (!creds || !activeQueueId) return;
    fetchData();
    const interval = setInterval(fetchData, POLLING_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [creds, activeQueueId, fetchData]);

  const dailyAggregatedHistory = useMemo(() => {
    if (activeTab === 'interval') return unifiedHistory.map(h => ({ ...h, timestamp: h.timestamp.split(' ')[1] }));
    const days: Record<string, any> = {};
    unifiedHistory.forEach(h => {
      const date = h.timestamp.split(' ')[0];
      if (!days[date]) days[date] = { offered: 0, answered: 0, abandoned: 0, mosSum: 0, mosCount: 0, ahtSum: 0, ahtCount: 0, slMet: 0, agentsMax: 0 };
      const d = days[date];
      d.offered += h.offered; d.answered += h.answered; d.abandoned += h.abandoned; d.agentsMax = Math.max(d.agentsMax, h.agentsCount);
      if (h.mos !== null) { d.mosSum += (h.mos * h.offered); d.mosCount += h.offered; }
      if (h.aht !== null) { d.ahtSum += (h.aht * h.answered); d.ahtCount += h.answered; }
      if (h.slPercent !== null) d.slMet += (h.slPercent * h.offered / 100);
    });
    return Object.keys(days).sort().map(date => ({
      timestamp: new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      offered: days[date].offered, answered: days[date].answered, abandoned: days[date].abandoned,
      mos: days[date].mosCount > 0 ? days[date].mosSum / days[date].mosCount : null,
      aht: days[date].ahtCount > 0 ? days[date].ahtSum / days[date].ahtCount : null,
      slPercent: days[date].offered > 0 ? (days[date].slMet / days[date].offered) * 100 : null,
      agentsCount: days[date].agentsMax, conversationsCount: days[date].offered
    }));
  }, [unifiedHistory, activeTab]);

  const metrics = useMemo(() => {
    const totalOffered = dailyAggregatedHistory.reduce((acc, d) => acc + d.offered, 0);
    const totalAnswered = dailyAggregatedHistory.reduce((acc, d) => acc + d.answered, 0);
    const totalAbandoned = dailyAggregatedHistory.reduce((acc, d) => acc + d.abandoned, 0);
    const totalAgents = agentStats.length;
    const totalSlMet = dailyAggregatedHistory.reduce((acc, d) => acc + (d.slPercent !== null ? (d.slPercent * d.offered / 100) : 0), 0);
    const avgSL = totalOffered > 0 ? (totalSlMet / totalOffered) * 100 : 0;
    const mosOffered = dailyAggregatedHistory.reduce((acc, d) => acc + (d.mos !== null ? d.offered : 0), 0);
    const mosWeight = dailyAggregatedHistory.reduce((acc, d) => acc + (d.mos !== null ? d.mos * d.offered : 0), 0);
    const avgMOS = mosOffered > 0 ? (mosWeight / mosOffered) : 0;
    const totalHT = dailyAggregatedHistory.reduce((acc, d) => acc + (d.aht !== null ? (d.aht * d.answered) : 0), 0);
    const avgAHT = totalAnswered > 0 ? (totalHT / totalAnswered) : 0;
    const avgCalls = totalAgents > 0 ? totalAnswered / totalAgents : 0;

    const intervals = dailyAggregatedHistory.map(h => ({
      mos: h.mos || 0,
      sl: h.slPercent || 0,
      offered: h.offered,
      answered: h.answered,
      abandoned: h.abandoned,
      agents: h.agentsCount,
      aht: h.aht || 0,
      avgCalls: h.agentsCount > 0 ? h.answered / h.agentsCount : 0
    }));

    const max = {
      mos: Math.max(...intervals.map(i => i.mos)),
      sl: Math.max(...intervals.map(i => i.sl)),
      offered: Math.max(...intervals.map(i => i.offered)),
      answered: Math.max(...intervals.map(i => i.answered)),
      abandoned: Math.max(...intervals.map(i => i.abandoned)),
      agents: Math.max(...intervals.map(i => i.agents)),
      aht: Math.max(...intervals.map(i => i.aht)),
      avgCalls: Math.max(...intervals.map(i => i.avgCalls))
    };

    const min = {
      mos: Math.min(...intervals.filter(i => i.mos > 0).map(i => i.mos)),
      sl: Math.min(...intervals.filter(i => i.sl > 0).map(i => i.sl)),
      offered: Math.min(...intervals.map(i => i.offered)),
      answered: Math.min(...intervals.map(i => i.answered)),
      abandoned: Math.min(...intervals.map(i => i.abandoned)),
      agents: Math.min(...intervals.map(i => i.agents)),
      aht: Math.min(...intervals.filter(i => i.aht > 0).map(i => i.aht)),
      avgCalls: Math.min(...intervals.filter(i => i.avgCalls > 0).map(i => i.avgCalls))
    };

    return { 
      summary: { mos: avgMOS, sl: avgSL, offered: totalOffered, answered: totalAnswered, abandoned: totalAbandoned, agents: totalAgents, aht: avgAHT, avgCalls: avgCalls },
      max, 
      min: { ...min, mos: isFinite(min.mos) ? min.mos : 0, sl: isFinite(min.sl) ? min.sl : 0, aht: isFinite(min.aht) ? min.aht : 0, avgCalls: isFinite(min.avgCalls) ? min.avgCalls : 0 }
    };
  }, [dailyAggregatedHistory, agentStats]);

  const handleExportPDF = async () => {
    if (!pdfTemplateRef.current) return;
    const element = pdfTemplateRef.current;
    const opt = {
      margin: 10,
      filename: `HorizonCCaaS_Report_${selectedDate}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, logging: false },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
    };
    // @ts-ignore
    window.html2pdf().from(element).set(opt).save();
  };

  const handleRunAnalysis = useCallback(async () => {
    if (!dailyAggregatedHistory.length) return;
    setIsAnalyzing(true);
    setAnalysis(null);
    try {
      const mosData = dailyAggregatedHistory.filter(d => d.mos != null).map(d => ({ timestamp: d.timestamp, mos: d.mos!, conversationsCount: d.offered }));
      const result = await analyzeMOSPerformance(mosData);
      setAnalysis(result);
    } catch (err: any) { setError(err.message === "RE-AUTH_REQUIRED" ? "Gemini API Key missing." : err.message); } finally { setIsAnalyzing(false); }
  }, [dailyAggregatedHistory]);

  const handleConnect = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsLoading(true); setError(null);
    try {
      const gCreds: GenesysCredentials = { ...formData, clientId: formData.clientId.trim(), clientSecret: formData.clientSecret.trim(), orgName: formData.orgName.trim() };
      clearToken();
      const { queueId, actualRegion: foundRegion } = await getQueueIdByName(gCreds, formData.queueName.trim());
      setCreds(gCreds); setActiveQueueId(queueId); setActualRegion(foundRegion); setIsConfigOpen(false);
    } catch (err: any) { setError(err.message); } finally { setIsLoading(false); }
  };

  const getRAGColor = (type: 'mos' | 'sl' | 'abandoned', value: number, offered?: number) => {
    if (type === 'mos') {
      return value < 4.3 ? 'text-red-500' : value < 4.8 ? 'text-amber-500' : 'text-emerald-500';
    }
    if (type === 'sl') {
      return value < 80 ? 'text-red-500' : value < 90 ? 'text-amber-500' : 'text-emerald-500';
    }
    if (type === 'abandoned') {
      const percent = offered && offered > 0 ? (value / offered) * 100 : 0;
      return percent > 10 ? 'text-red-500' : percent > 5 ? 'text-amber-500' : 'text-emerald-500';
    }
    return 'text-slate-900 dark:text-white';
  }

  const renderMetricRow = (label: string, data: any, rowType: 'summary' | 'max' | 'min') => {
    const bgMap = { summary: "bg-white dark:bg-slate-900", max: "bg-indigo-50/40 dark:bg-indigo-900/10", min: "bg-slate-50 dark:bg-slate-800/40" };
    const isSummary = rowType === 'summary';
    const isMax = rowType === 'max';
    const prefix = isSummary ? 'Total' : (isMax ? 'MAX' : 'MIN');
    const avgPrefix = isSummary ? 'Avg.' : (isMax ? 'MAX' : 'MIN');
    const blackColor = "text-slate-900 dark:text-white";

    return (
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 md:gap-3">
        <KPIBox label={`${avgPrefix} MOS`} value={data.mos.toFixed(2)} icon="fa-microphone-lines" color={getRAGColor('mos', data.mos)} bg={bgMap[rowType]} />
        <KPIBox label={`${avgPrefix} SL%`} value={`${data.sl.toFixed(1)}%`} icon="fa-bolt" color={getRAGColor('sl', data.sl)} bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Offered`} value={data.offered} icon="fa-phone-volume" color={blackColor} bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Answered`} value={data.answered} icon="fa-headset" color={blackColor} bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Abandoned`} value={data.abandoned} icon="fa-phone-slash" color={getRAGColor('abandoned', data.abandoned, data.offered)} bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Agents`} value={data.agents} icon="fa-users" color={blackColor} bg={bgMap[rowType]} />
        <KPIBox label={isSummary ? "AHT" : `${prefix} AHT`} value={`${data.aht.toFixed(0)}s`} icon="fa-clock" color={blackColor} bg={bgMap[rowType]} />
        <KPIBox label={`${avgPrefix} Calls/Agent`} value={data.avgCalls.toFixed(1)} icon="fa-calculator" color={blackColor} bg={bgMap[rowType]} />
      </div>
    );
  };

  const topCaller = topCallers[0] || null;

  const folderColors: Record<SubTabType, string> = {
    summary: '#facc15',   // Sun Yellow
    charts: '#f97316',    // Vibrant Orange
    agents: '#ec4899',    // Hot Pink
    wrapup: '#8b5cf6',    // Royal Purple
    branches: '#3b82f6',  // Deep Blue
    topcallers: '#14b8a6', // Jungle Teal
    aiforensics: '#6366f1' // AI Indigo
  };

  const activeColor = folderColors[activeSubTab];

  return (
    <div className={`min-h-screen relative flex flex-col ${isDarkMode ? 'dark' : ''} overflow-x-hidden`}>
      {isFetching && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/40 dark:bg-slate-900/40 backdrop-blur-[2px]">
          <div className="bg-white dark:bg-slate-800 p-6 md:p-8 rounded-3xl md:rounded-[3rem] shadow-2xl border border-slate-100 dark:border-slate-700 flex flex-col items-center gap-4">
            <div className="w-10 h-10 md:w-12 md:h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-[10px] md:text-xs font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400">Syncing Telemetry</p>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-40 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 h-20 md:h-28 flex items-center justify-between">
        <div className="flex items-center gap-3 md:gap-4 overflow-hidden">
          <div className="w-10 h-10 md:w-14 md:h-14 bg-slate-900 dark:bg-indigo-600 rounded-xl md:rounded-2xl flex-shrink-0 flex items-center justify-center shadow-lg"><i className="fa-solid fa-tower-broadcast text-white text-base md:text-xl"></i></div>
          <div className="flex flex-col text-slate-900 dark:text-white truncate">
            <h1 className="text-lg md:text-2xl font-black uppercase leading-none truncate">Horizon CCaaS</h1>
            <div className="flex flex-col text-[6px] md:text-[8px] font-black text-indigo-500 dark:text-indigo-400 uppercase tracking-wider mt-0.5 md:mt-1 space-y-0 md:space-y-0.5">
              <span className="truncate">Genesys Cloud CX2 (UAE)</span>
              <span className="truncate">Super Chicken Queue</span>
              <span className="truncate">Baghdad (09:00 - 03:00 +1d)</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 md:gap-4">
          {deferredPrompt && !isStandalone && (
            <button 
              onClick={handleInstallClick} 
              className="px-3 md:px-4 py-2 bg-emerald-500 text-white text-[9px] md:text-[10px] font-black uppercase tracking-widest rounded-xl shadow-lg shadow-emerald-500/20 transition-transform active:scale-95 flex items-center gap-1"
            >
              <i className="fa-solid fa-download"></i> <span className="hidden sm:inline">Install App</span>
            </button>
          )}
          {!isConfigOpen && (
            <button onClick={handleExportPDF} className="w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/20"><i className="fa-solid fa-file-pdf text-xs md:text-base"></i></button>
          )}
          <button onClick={() => setIsDarkMode(!isDarkMode)} className="w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500"><i className={`fa-solid ${isDarkMode ? 'fa-sun' : 'fa-moon'} text-xs md:text-base`}></i></button>
          <button onClick={() => setIsConfigOpen(true)} className="w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500"><i className="fa-solid fa-sliders text-xs md:text-base"></i></button>
        </div>
      </header>

      {/* Physical Overlapping Folder Tabs */}
      {!isConfigOpen && (
        <div className="sticky top-20 md:top-28 z-30 bg-slate-50 dark:bg-[#020617] px-2 md:px-10 pt-8 md:pt-12 transition-colors">
          <div className="flex items-end max-w-[1500px] mx-auto overflow-x-auto custom-scrollbar scroll-smooth pb-1">
            {(['summary', 'charts', 'agents', 'wrapup', 'branches', 'topcallers', 'aiforensics'] as SubTabType[]).map((st, index) => {
              const isActive = activeSubTab === st;
              let label: string = st;
              if (st === 'summary') label = 'Summary';
              if (st === 'charts') label = 'Charts';
              if (st === 'agents') label = 'Perf.';
              if (st === 'wrapup') label = 'Wrap-Up';
              if (st === 'branches') label = 'Branch';
              if (st === 'topcallers') label = 'Callers';
              if (st === 'aiforensics') label = 'AI Lab';
              
              const color = folderColors[st];
              
              return (
                <button 
                  key={st} 
                  onClick={() => setActiveSubTab(st)} 
                  style={{ 
                    backgroundColor: color,
                    zIndex: isActive ? 50 : 10 + index,
                    marginLeft: index === 0 ? 0 : (window.innerWidth < 768 ? '-0.8rem' : '-1.5rem'),
                    clipPath: 'polygon(0% 100%, 12% 0%, 88% 0%, 100% 100%)'
                  }}
                  className={`
                    flex-shrink-0 px-5 md:px-10 py-3 md:py-5 text-[8px] md:text-[10px] font-black uppercase tracking-[0.05em] transition-all duration-300 relative
                    ${isActive 
                      ? 'translate-y-0 opacity-100 shadow-[0_-15px_30px_-5px_rgba(0,0,0,0.3)]' 
                      : 'translate-y-2 opacity-80 hover:translate-y-0 shadow-[0_-5px_15px_-5px_rgba(0,0,0,0.2)]'
                    }
                  `}
                >
                  <span className={isActive ? 'text-slate-900 dark:text-slate-900 drop-shadow-sm font-black' : 'text-white/90 font-bold'}>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Folder Body */}
      <main className="flex-grow max-w-[1500px] w-full mx-auto p-2 md:p-3 overflow-visible">
        {isConfigOpen ? (
          <div className="max-w-xl mx-auto py-6 md:py-10">
            <div className="bg-white dark:bg-slate-900 p-6 md:p-10 rounded-3xl md:rounded-[3rem] shadow-2xl relative overflow-hidden group">
               <div className="absolute inset-0 bg-slate-400/5 backdrop-blur-3xl group-hover:opacity-0 transition-opacity duration-1000"></div>
               <h2 className="text-xl md:text-2xl font-black mb-6 md:mb-8 text-center uppercase tracking-tight relative z-10 dark:text-white">CX Provisioning</h2>
               <form onSubmit={handleConnect} className="space-y-4 relative z-10">
                 <input type="text" placeholder="Client ID" value={formData.clientId} onChange={e => setFormData({...formData, clientId: e.target.value})} className="w-full p-4 bg-slate-50/50 dark:bg-slate-800/50 rounded-xl md:rounded-2xl dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
                 <input type="password" placeholder="Client Secret" value={formData.clientSecret} onChange={e => setFormData({...formData, clientSecret: e.target.value})} className="w-full p-4 bg-slate-50/50 dark:bg-slate-800/50 rounded-xl md:rounded-2xl dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
                 <div className="grid grid-cols-2 gap-4">
                   <input type="text" placeholder="Queue Name" value={formData.queueName} onChange={e => setFormData({...formData, queueName: e.target.value})} className="p-4 bg-slate-50/50 dark:bg-slate-800/50 rounded-xl md:rounded-2xl dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
                   <input type="number" step="0.1" value={formData.threshold} onChange={e => setFormData({...formData, threshold: parseFloat(e.target.value)})} className="p-4 bg-slate-50/50 dark:bg-slate-800/50 rounded-xl md:rounded-2xl dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
                 </div>
                 <button type="submit" className="w-full py-4 md:py-5 bg-indigo-600 text-white font-black rounded-2xl md:rounded-3xl hover:bg-indigo-700 transition-all uppercase tracking-widest shadow-xl shadow-indigo-500/20 text-xs md:text-sm">Connect</button>
                 
                 {deferredPrompt && !isStandalone && (
                   <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col items-center gap-2">
                     <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Enhanced Experience Available</p>
                     <button 
                        type="button"
                        onClick={handleInstallClick}
                        className="flex items-center gap-2 text-indigo-500 dark:text-indigo-400 font-black uppercase text-[10px] tracking-widest hover:scale-105 transition-transform"
                     >
                       <i className="fa-solid fa-mobile-screen-button"></i>
                       Install Monitor App
                     </button>
                   </div>
                 )}

                 {error && <p className="text-red-500 text-center font-bold text-[10px] md:text-xs">{error}</p>}
               </form>
            </div>
          </div>
        ) : (
          <div 
            style={{ 
              backgroundColor: activeColor, 
              borderColor: activeColor,
              boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)'
            }}
            className="rounded-[2rem] md:rounded-[3rem] p-1 md:p-3 border-t-[6px] md:border-t-[10px] min-h-[500px] md:min-h-[800px] transition-all duration-500 overflow-visible"
          >
            <div className="bg-white dark:bg-slate-900 rounded-[1.8rem] md:rounded-[2.5rem] p-3 md:p-10 min-h-[480px] md:min-h-[780px] overflow-hidden">
              <div className="space-y-6 md:space-y-10 animate-in fade-in zoom-in-95 duration-500">
                
                {activeSubTab === 'summary' && (
                  <div className="space-y-6 md:space-y-10">
                    <div className="space-y-4">
                      {renderMetricRow('Summary', metrics.summary, 'summary')}
                      {renderMetricRow('MAX', metrics.max, 'max')}
                      {renderMetricRow('MIN', metrics.min, 'min')}
                    </div>
                  </div>
                )}

                {activeSubTab === 'charts' && (
                  <div className="grid grid-cols-1 gap-6 md:gap-8 overflow-visible">
                     <div className="bg-slate-50 dark:bg-slate-800/30 p-4 md:p-8 rounded-2xl md:rounded-[3rem] border border-slate-100 dark:border-slate-800">
                       <h3 className="text-[8px] md:text-[10px] font-black uppercase mb-4 md:mb-6 text-slate-400 tracking-widest">Quality Trend (MOS)</h3>
                       <MOSChart data={dailyAggregatedHistory} threshold={formData.threshold} />
                     </div>
                     <div className="bg-slate-50 dark:bg-slate-800/30 p-4 md:p-8 rounded-2xl md:rounded-[3rem] border border-slate-100 dark:border-slate-800">
                       <h3 className="text-[8px] md:text-[10px] font-black uppercase mb-4 md:mb-6 text-slate-400 tracking-widest">Traffic Density & SL%</h3>
                       <div className="h-[250px] md:h-[350px]"><UnifiedDashboardChart data={dailyAggregatedHistory} /></div>
                     </div>
                     <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
                        <div className="bg-slate-50 dark:bg-slate-800/30 p-4 md:p-8 rounded-2xl md:rounded-[3rem]">
                          <h3 className="text-[8px] md:text-[10px] font-black uppercase mb-4 md:mb-6 text-slate-400 tracking-widest">Avg Handle Time (AHT)</h3>
                          <AHTChart data={dailyAggregatedHistory} />
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-800/30 p-4 md:p-8 rounded-2xl md:rounded-[3rem]">
                          <h3 className="text-[8px] md:text-[10px] font-black uppercase mb-4 md:mb-6 text-slate-400 tracking-widest">Logged Agents Trend</h3>
                          <AgentsChart data={dailyAggregatedHistory} />
                        </div>
                     </div>
                  </div>
                )}

                {activeSubTab === 'agents' && (
                  <div className="bg-white dark:bg-slate-900 overflow-visible">
                     <h3 className="text-base md:text-xl font-black mb-6 md:mb-8 uppercase tracking-tight text-slate-900 dark:text-white">Agent Performance Grid</h3>
                     <AgentPerformanceTable agents={agentStats} />
                  </div>
                )}

                {activeSubTab === 'wrapup' && (
                  <div className="bg-white dark:bg-slate-900 h-full overflow-visible">
                     <h3 className="text-base md:text-xl font-black mb-6 md:mb-8 uppercase tracking-tight text-slate-900 dark:text-white">Wrap-Up Code Frequency</h3>
                     <div className="h-[400px] md:h-[600px] min-w-[300px]"><WrapUpChart data={wrapUpData} /></div>
                  </div>
                )}

                {activeSubTab === 'branches' && (
                  <div className="space-y-6 md:space-y-8 h-full overflow-visible">
                    <div className="bg-slate-50 dark:bg-slate-800/30 p-4 md:p-8 rounded-2xl md:rounded-[3rem]">
                       <h3 className="text-base md:text-xl font-black mb-6 md:mb-8 uppercase tracking-tight text-slate-900 dark:text-white">Branch Traffic Ranking</h3>
                       <div className="h-[400px] md:h-[600px] min-w-[300px]"><BranchChart data={branchData} /></div>
                    </div>
                  </div>
                )}

                {activeSubTab === 'topcallers' && (
                  <div className="space-y-6 md:space-y-10 overflow-visible">
                    <div className="bg-amber-50/50 dark:bg-amber-900/10 p-6 md:p-8 rounded-2xl md:rounded-[3rem] border border-amber-100 dark:border-amber-900/20 shadow-sm flex flex-col sm:flex-row items-center justify-between max-w-md mx-auto group gap-6 md:gap-8">
                        <div className="flex flex-col items-center sm:items-start flex-1 min-w-0">
                          <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl md:rounded-2xl bg-amber-100 dark:bg-amber-800 flex items-center justify-center mb-4">
                            <i className="fa-solid fa-address-card text-amber-600 dark:text-amber-400 text-base md:text-lg"></i>
                          </div>
                          <p className="text-[8px] md:text-[9px] font-black uppercase text-amber-600 dark:text-amber-500 mb-1 tracking-[0.2em]">Top Individual Caller</p>
                          <p className="text-xl md:text-2xl font-black tracking-tighter text-amber-900 dark:text-white truncate w-full text-center sm:text-left">{topCaller?.number || 'N/A'}</p>
                          {topCaller && <p className="text-[9px] md:text-[10px] font-black text-amber-700 dark:text-amber-300 mt-2 uppercase">{topCaller.count} Calls</p>}
                        </div>
                        <div className="flex-shrink-0 relative h-16 w-16 md:h-20 md:w-20 flex items-center justify-center">
                          <div className="absolute inset-0 bg-amber-400/10 rounded-full animate-pulse"></div>
                          <i className="fa-solid fa-mobile-retro text-4xl md:text-5xl text-amber-600 dark:text-amber-400 transform -rotate-12"></i>
                        </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/30 p-4 md:p-8 rounded-2xl md:rounded-[3rem]">
                       <h3 className="text-base md:text-xl font-black mb-6 md:mb-8 uppercase tracking-tight text-slate-900 dark:text-white">High-Volume Leaderboard</h3>
                       <div className="h-[400px] md:h-[500px]"><TopCallersChart data={topCallers} /></div>
                    </div>
                  </div>
                )}

                {activeSubTab === 'aiforensics' && (
                  <div className="space-y-6 md:space-y-10 overflow-visible">
                    <div className="bg-slate-900 p-6 md:p-10 rounded-2xl md:rounded-[3rem] text-white shadow-2xl">
                       <div className="flex flex-col md:flex-row justify-between items-center mb-8 md:mb-10 gap-6">
                         <div className="text-center md:text-left">
                           <h3 className="text-xl md:text-2xl font-black uppercase tracking-tight">AI Quality Forensics</h3>
                           <p className="text-[8px] md:text-[10px] text-indigo-400 font-bold uppercase tracking-widest">Gemini 3 Pro Hypothesis Lab</p>
                         </div>
                         <button onClick={handleRunAnalysis} disabled={isAnalyzing} className="w-full md:w-auto px-6 md:px-10 py-4 md:py-5 bg-white text-slate-900 font-black rounded-2xl md:rounded-3xl text-[10px] md:text-xs hover:bg-slate-200 transition-all uppercase tracking-widest shadow-xl shadow-white/10">Execute Lab Run</button>
                       </div>
                       <div className="bg-black/30 p-4 md:p-8 rounded-xl md:rounded-[2rem] min-h-[300px] md:min-h-[500px] border border-white/5 shadow-inner">
                         {analysis ? <SimpleMarkdown content={analysis} /> : (
                           <div className="flex flex-col items-center justify-center py-20 md:py-40 opacity-20">
                             <i className="fa-solid fa-brain text-5xl md:text-7xl mb-6 animate-pulse"></i>
                             <p className="uppercase font-black tracking-[0.2em] md:tracking-[0.4em] text-center text-[10px] md:text-sm">Awaiting Forensic Data Load<br/><span className="text-[8px] opacity-50 mt-4 block">Click the button above to start AI hypothesis generation</span></p>
                           </div>
                         )}
                       </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Hidden PDF Template for Export */}
      <div style={{ position: 'absolute', left: '-9999px', top: 0, width: '800px' }}>
        <div ref={pdfTemplateRef} className="p-10 bg-white text-slate-900 space-y-8 font-sans">
          <div className="text-center border-b-4 border-slate-900 pb-6">
            <h1 className="text-4xl font-black uppercase tracking-tighter">Horizon CCaaS</h1>
            <div className="mt-4 space-y-1 font-bold text-slate-600 uppercase tracking-widest text-xs">
              <p>Organization: {GENESYS_ORG_DEFAULT}</p>
              <p>Queue: Super Chicken Queue</p>
              <p>Shift Region: Baghdad (09:00 - 03:00 +1d)</p>
              <p>Report Date: {selectedDate}</p>
              <p>Exported On: {new Date().toLocaleString()}</p>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-xl font-black uppercase tracking-widest border-l-8 border-slate-900 pl-4">I. Key Performance Summary</h2>
            <div className="grid grid-cols-4 gap-4">
               <div className="p-4 border-2 border-slate-100 rounded-2xl text-center">
                 <p className="text-[8px] font-black uppercase text-slate-400">Avg MOS</p>
                 <p className="text-2xl font-black">{metrics.summary.mos.toFixed(2)}</p>
               </div>
               <div className="p-4 border-2 border-slate-100 rounded-2xl text-center">
                 <p className="text-[8px] font-black uppercase text-slate-400">Avg SL%</p>
                 <p className="text-2xl font-black">{metrics.summary.sl.toFixed(1)}%</p>
               </div>
               <div className="p-4 border-2 border-slate-100 rounded-2xl text-center">
                 <p className="text-[8px] font-black uppercase text-slate-400">Offered</p>
                 <p className="text-2xl font-black">{metrics.summary.offered}</p>
               </div>
               <div className="p-4 border-2 border-slate-100 rounded-2xl text-center">
                 <p className="text-[8px] font-black uppercase text-slate-400">Abandoned</p>
                 <p className="text-2xl font-black">{metrics.summary.abandoned}</p>
               </div>
            </div>
          </div>

          <div className="page-break" />

          <div className="space-y-8">
            <h2 className="text-xl font-black uppercase tracking-widest border-l-8 border-slate-900 pl-4">II. Detailed Analytics</h2>
            
            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Quality Trend (MOS)</h3>
              <div className="h-[300px] border p-4 rounded-3xl"><MOSChart data={dailyAggregatedHistory} threshold={formData.threshold} /></div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Traffic Density & Service Level</h3>
              <div className="h-[350px] border p-4 rounded-3xl"><UnifiedDashboardChart data={dailyAggregatedHistory} /></div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Average Handle Time (AHT)</h3>
              <div className="h-[250px] border p-4 rounded-3xl"><AHTChart data={dailyAggregatedHistory} /></div>
            </div>

            <div className="page-break" />

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Resource Allocation (Agents)</h3>
              <div className="h-[250px] border p-4 rounded-3xl"><AgentsChart data={dailyAggregatedHistory} /></div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Wrap-Up Code Analysis</h3>
              <div className="h-[500px] border p-4 rounded-3xl"><WrapUpChart data={wrapUpData} /></div>
            </div>

            <div className="page-break" />

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Branch Traffic Distribution</h3>
              <div className="h-[500px] border p-4 rounded-3xl"><BranchChart data={branchData} /></div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-black uppercase text-slate-500">Top Individual Callers</h3>
              <div className="h-[400px] border p-4 rounded-3xl"><TopCallersChart data={topCallers} /></div>
            </div>
          </div>

          <div className="page-break" />

          <div className="space-y-4">
            <h2 className="text-xl font-black uppercase tracking-widest border-l-8 border-slate-900 pl-4">III. Agent Performance Grid</h2>
            <div className="border rounded-3xl p-2 bg-slate-50 overflow-hidden">
               <AgentPerformanceTable agents={agentStats} />
            </div>
          </div>

          <div className="text-center pt-20 border-t border-slate-100">
             <p className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-300">Horizon CCaaS Analytics Platform</p>
          </div>
        </div>
      </div>

      <footer className="py-12 text-center text-[10px] font-black text-slate-400 uppercase tracking-[0.3em]">Built by Amr Kamal • Horizon CCaaS Enterprise</footer>
    </div>
  );
};

export default App;
