import React, { useRef, useEffect, useState } from 'react';
import * as tf from '@tensorflow/tfjs';
import * as posenet from '@tensorflow-models/posenet';

const PoseDetection = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [model, setModel] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isHandCoveringFace, setIsHandCoveringFace] = useState(false);
  const [alertShown, setAlertShown] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState('');
  const [stream, setStream] = useState(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Get available cameras
  useEffect(() => {
    const getCameras = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(device => device.kind === 'videoinput');
        setCameras(videoDevices);
        if (videoDevices.length > 0 && !selectedCamera) {
          setSelectedCamera(videoDevices[0].deviceId);
        }
      } catch (err) {
        console.error('Error getting cameras:', err);
      }
    };

    getCameras();
  }, [selectedCamera]);

  // Initialize model
  useEffect(() => {
    const loadModel = async () => {
      try {
        console.log('Loading PoseNet model...');
        const net = await posenet.load({
          architecture: 'MobileNetV1',
          outputStride: 16,
          inputResolution: { width: 640, height: 480 },
          multiplier: 0.75
        });
        setModel(net);
        console.log('PoseNet model loaded successfully');
      } catch (err) {
        console.error('Error loading model:', err);
        setError(err.message);
      }
    };

    loadModel();
  }, []);

  // Setup camera
  useEffect(() => {
    const setupCamera = async () => {
      if (!selectedCamera) return;

      try {
        // Stop existing stream
        if (stream) {
          stream.getTracks().forEach(track => track.stop());
        }

        // Start new stream
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { 
            deviceId: selectedCamera,
            width: 640, 
            height: 480 
          }
        });
        
        setStream(newStream);
        
        if (videoRef.current) {
          videoRef.current.srcObject = newStream;
          videoRef.current.onloadedmetadata = () => {
            videoRef.current.play();
            setIsLoading(false);
            console.log('Camera setup complete');
          };
        }
      } catch (err) {
        console.error('Error setting up camera:', err);
        setError(err.message);
        setIsLoading(false);
      }
    };

    if (selectedCamera) {
      setupCamera();
    }

    // Cleanup function
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [selectedCamera]);

  // TTS function to speak message at full volume
  const speakMessage = (message) => {
    if (isSpeaking) return; // Prevent overlapping speech
    
    if ('speechSynthesis' in window) {
      setIsSpeaking(true);
      
      // Cancel any ongoing speech
      window.speechSynthesis.cancel();
      
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.volume = 1.0; // Full volume as requested
      utterance.rate = 1.0; // Normal speed
      utterance.pitch = 1.0; // Normal pitch
      
      utterance.onend = () => {
        setIsSpeaking(false);
      };
      
      utterance.onerror = (event) => {
        console.error('TTS error:', event.error);
        setIsSpeaking(false);
      };
      
      window.speechSynthesis.speak(utterance);
    } else {
      console.warn('Text-to-speech not supported in this browser');
      // Fallback to alert if TTS is not supported
      alert(message);
    }
  };

  // Calculate distance between two points
  const calculateDistance = (point1, point2) => {
    const dx = point1.x - point2.x;
    const dy = point1.y - point2.y;
    return Math.sqrt(dx * dx + dy * dy);
  };

  // Check if hand is covering face
  const checkHandCoveringFace = (poses) => {
    if (poses.length === 0) return false;

    const pose = poses[0];
    const keypoints = pose.keypoints;

    // Get face keypoints (nose, left eye, right eye)
    const nose = keypoints.find(kp => kp.part === 'nose');
    const leftEye = keypoints.find(kp => kp.part === 'leftEye');
    const rightEye = keypoints.find(kp => kp.part === 'rightEye');

    // Get hand keypoints (wrists)
    const leftWrist = keypoints.find(kp => kp.part === 'leftWrist');
    const rightWrist = keypoints.find(kp => kp.part === 'rightWrist');

    // Check if we have the necessary keypoints with good confidence
    const facePoints = [nose, leftEye, rightEye].filter(point => 
      point && point.score > 0.5
    );
    const handPoints = [leftWrist, rightWrist].filter(point => 
      point && point.score > 0.5
    );

    if (facePoints.length === 0 || handPoints.length === 0) {
      return false;
    }

    // Calculate average face position
    const avgFaceX = facePoints.reduce((sum, point) => sum + point.position.x, 0) / facePoints.length;
    const avgFaceY = facePoints.reduce((sum, point) => sum + point.position.y, 0) / facePoints.length;
    const faceCenter = { x: avgFaceX, y: avgFaceY };

    // Check if any hand is close to the face
    const threshold = 100; // pixels - adjust this value for sensitivity
    
    for (const hand of handPoints) {
      const distance = calculateDistance(faceCenter, hand.position);
      if (distance < threshold) {
        return true;
      }
    }

    return false;
  };

  // Draw pose on canvas
  const drawPose = (poses, ctx, video) => {
    if (poses.length === 0) return;

    const pose = poses[0];
    const keypoints = pose.keypoints;

    // Clear canvas
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Get scaling factors
    const scaleX = ctx.canvas.width / video.videoWidth;
    const scaleY = ctx.canvas.height / video.videoHeight;

    // Draw keypoints
    keypoints.forEach(keypoint => {
      if (keypoint.score > 0.5) {
        // Scale the coordinates to match canvas size
        const x = keypoint.position.x * scaleX;
        const y = keypoint.position.y * scaleY;
        
        // Different colors for different body parts
        let color = 'red';
        if (['nose', 'leftEye', 'rightEye'].includes(keypoint.part)) {
          color = 'blue'; // Face parts in blue
        } else if (['leftWrist', 'rightWrist'].includes(keypoint.part)) {
          color = 'green'; // Hands in green
        }

        ctx.beginPath();
        ctx.arc(x, y, 8, 0, 2 * Math.PI);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        // Add labels with background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x + 10, y - 15, keypoint.part.length * 8, 20);
        ctx.fillStyle = 'white';
        ctx.font = '12px Arial';
        ctx.fillText(keypoint.part, x + 12, y);
      }
    });
  };

  // Main detection loop
  useEffect(() => {
    if (!model || !videoRef.current || isLoading) return;

    const detectPose = async () => {
      try {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        
        if (video.readyState === 4 && canvas && video.videoWidth > 0 && video.videoHeight > 0) {
          const ctx = canvas.getContext('2d');
          
          // Set canvas size to match displayed video size
          const rect = video.getBoundingClientRect();
          canvas.width = rect.width;
          canvas.height = rect.height;

          // Detect poses
          const poses = await model.estimatePoses(video, {
            flipHorizontal: false,
            decodingMethod: 'single-person'
          });

          // Draw poses on canvas
          drawPose(poses, ctx, video);

          // Check if hand is covering face
          const handCoveringFace = checkHandCoveringFace(poses);
          setIsHandCoveringFace(handCoveringFace);

          // Use TTS if hand is covering face and alert hasn't been shown recently
          if (handCoveringFace && !alertShown) {
            speakMessage('Stop scratching!');
            setAlertShown(true);
            
            // Reset alert after 3 seconds to allow for new alerts
            setTimeout(() => setAlertShown(false), 3000);
          }
        }
      } catch (err) {
        console.error('Error during pose detection:', err);
      }
    };

    // Run detection every 100ms
    const intervalId = setInterval(detectPose, 100);

    return () => clearInterval(intervalId);
  }, [model, isLoading, alertShown]);

  // Handle camera change
  const handleCameraChange = (event) => {
    setSelectedCamera(event.target.value);
  };

  if (error) {
    return (
      <div style={{ padding: '20px', textAlign: 'center' }}>
        <h2>Error</h2>
        <p>Failed to initialize camera or load model: {error}</p>
        <p>Please make sure you have granted camera permissions and try refreshing the page.</p>
      </div>
    );
  }

  return (
    <div style={{ padding: '20px', textAlign: 'center' }}>
      <h1>Hand-to-Face Detection</h1>
      <p>This app uses PoseNet to detect when your hand is covering your face.</p>
      
      {isLoading && (
        <div>
          <p>Loading PoseNet model and initializing camera...</p>
          <p>Please allow camera access when prompted.</p>
        </div>
      )}

      <div style={{ position: 'relative', display: 'inline-block' }}>
        <video
          ref={videoRef}
          style={{
            width: '640px',
            height: '480px',
            border: '2px solid #ccc',
            borderRadius: '8px'
          }}
          playsInline
          muted
        />
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '640px',
            height: '480px',
            pointerEvents: 'none'
          }}
        />
      </div>

      {cameras.length > 1 && (
        <div style={{ marginTop: '20px', marginBottom: '20px' }}>
          <label htmlFor="camera-select" style={{ marginRight: '10px' }}>
            <strong>Select Camera:</strong>
          </label>
          <select 
            id="camera-select"
            value={selectedCamera} 
            onChange={handleCameraChange}
            style={{
              padding: '5px 10px',
              borderRadius: '5px',
              border: '1px solid #ccc',
              fontSize: '14px'
            }}
          >
            {cameras.map((camera, index) => (
              <option key={camera.deviceId} value={camera.deviceId}>
                {camera.label || `Camera ${index + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      <div style={{ marginTop: '20px' }}>
        <div style={{
          padding: '10px',
          borderRadius: '5px',
          backgroundColor: isHandCoveringFace ? '#ffebee' : '#e8f5e8',
          border: `2px solid ${isHandCoveringFace ? '#f44336' : '#4caf50'}`,
          display: 'inline-block',
          minWidth: '200px'
        }}>
          <strong>Status: </strong>
          <span style={{ color: isHandCoveringFace ? '#f44336' : '#4caf50' }}>
            {isHandCoveringFace ? '⚠️ Hand covering face!' : '✅ Face clear'}
          </span>
        </div>
      </div>

      <div style={{ marginTop: '20px', fontSize: '14px', color: '#666' }}>
        <p><strong>Instructions:</strong></p>
        <ul style={{ textAlign: 'left', display: 'inline-block' }}>
          <li>Make sure you're visible in the camera</li>
          <li>Move your hand close to your face to test the detection</li>
          <li>Blue dots show face keypoints (nose, eyes)</li>
          <li>Green dots show hand keypoints (wrists)</li>
          <li>You'll hear a voice message when your hand covers your face</li>
        </ul>
      </div>
    </div>
  );
};

export default PoseDetection;
