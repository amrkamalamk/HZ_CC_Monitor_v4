
import React, { useState, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, 
  Tooltip, ResponsiveContainer, Cell 
} from 'recharts';
import { BranchData } from '../types';

interface Props {
  data: BranchData[];
}

const BranchChart: React.FC<Props> = ({ data }) => {
  const isDark = document.documentElement.classList.contains('dark');
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Ensure data is sorted for ranking appearance
  const chartData = [...data].sort((a, b) => b.count - a.count);

  const leftMargin = isMobile ? 100 : 180;
  const labelWidth = isMobile ? 90 : 170;

  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart 
          data={chartData} 
          layout="vertical" 
          margin={{ top: 5, right: 30, left: leftMargin, bottom: 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke={isDark ? "#334155" : "#e2e8f0"} />
          <XAxis 
            type="number" 
            stroke={isDark ? "#64748b" : "#94a3b8"} 
            fontSize={isMobile ? 8 : 10}
            tickLine={false}
            axisLine={false}
          />
          <YAxis 
            type="category" 
            dataKey="name" 
            stroke={isDark ? "#94a3b8" : "#1e293b"} 
            fontSize={isMobile ? 9 : 11}
            tickLine={false}
            axisLine={false}
            width={labelWidth}
            fontWeight="700"
            orientation="left"
            tickFormatter={(val) => isMobile && val.length > 15 ? val.substring(0, 12) + '...' : val}
          />
          <Tooltip 
            cursor={{fill: isDark ? '#1e293b' : '#f8fafc'}}
            contentStyle={{ 
              borderRadius: '12px', 
              border: 'none', 
              boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
              fontSize: '12px',
              backgroundColor: isDark ? '#1e293b' : '#ffffff',
              color: isDark ? '#f8fafc' : '#1e293b'
            }}
          />
          <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={isMobile ? 20 : 28}>
            {chartData.map((entry, index) => (
              <Cell 
                key={`cell-${index}`} 
                fill={index === 0 ? "#10b981" : index < 3 ? "#6366f1" : "#818cf8"} 
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default BranchChart;
