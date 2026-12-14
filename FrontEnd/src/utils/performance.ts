export const isLowEndDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;

  if (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4) {
    return true;
  }
  if ((navigator as any).deviceMemory && (navigator as any).deviceMemory < 4) {
    return true;
  }
  // Mobile devices with small screens are often low-end
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return true;
  }
  return false;
};

export const getPerformanceSettings = () => {
  const lowEnd = isLowEndDevice();
  return {
    enable3DTruck: !lowEnd,
    enableShadows: !lowEnd,
    enableHeatmap: true, // Heatmap is core to the assessment, always enabled
    mapQuality: lowEnd ? 'low' : 'high',
    mapPitch: lowEnd ? 0 : 50, // Disable 3D tilt on low-end devices
    animationDuration: lowEnd ? 15000 : 10000, // Slower truck on weak devices
  };
};