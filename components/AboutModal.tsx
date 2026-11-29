'use client';

import { ShieldAlert, X } from 'lucide-react';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

export default function AboutModal({ open, onClose }: AboutModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2
            id="about-modal-title"
            className="text-base font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            About SirenZero
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close about dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-slate-600 leading-relaxed">
          <p className="text-slate-900 font-medium">
            A warning is only useful if you&apos;re ready.
          </p>
          <p>
            Inspired by Malaysia&apos;s MySiren emergency warning system, SirenZero bridges the gap between receiving a flood or hazard alert and knowing how to act calmly within your own neighbourhood.
          </p>

          <div className="space-y-2 pt-1 border-t border-slate-100">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                01. Real-World 3D Environment Reconstruction
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Transforms OpenStreetMap building footprints, road networks, rivers, drainage canals, and disaster relief centres (PPS) into a minimalist interactive 3D landscape.
              </p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                02. AI-Powered Disaster Rehearsal
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Walks households through realistic hypothetical emergencies, dynamically escalating flood depth and road disruptions on the 3D map while challenging assumptions and identifying preparedness gaps.
              </p>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
            <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              <strong>Preparedness Rehearsal Only:</strong> SirenZero is an educational disaster rehearsal and simulation platform. It is not a real-time disaster prediction engine or certified emergency navigation system. During real emergencies, follow official NADMA, JPS, PDRM, and MySiren directives.
            </p>
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
