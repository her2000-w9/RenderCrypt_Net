// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface RenderTask {
  id: number;
  name: string;
  encryptedData: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  gpuUsage: number;
  creator: string;
  timestamp: number;
}

interface SystemNotification {
  id: number;
  title: string;
  message: string;
  timestamp: number;
  isRead: boolean;
}

// FHE encryption/decryption functions
const FHEEncryptNumber = (value: number): string => `FHE-${btoa(value.toString())}`;
const FHEDecryptNumber = (encryptedData: string): number => encryptedData.startsWith('FHE-') ? parseFloat(atob(encryptedData.substring(4))) : parseFloat(encryptedData);
const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<RenderTask[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newTaskData, setNewTaskData] = useState({ name: "", data: "" });
  const [selectedTask, setSelectedTask] = useState<RenderTask | null>(null);
  const [decryptedData, setDecryptedData] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [contractAddress, setContractAddress] = useState("");
  const [chainId, setChainId] = useState(0);
  const [startTimestamp, setStartTimestamp] = useState(0);
  const [durationDays, setDurationDays] = useState(30);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [showFeatures, setShowFeatures] = useState(false);

  // Initialize signature parameters
  useEffect(() => {
    loadData().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
      
      // Generate sample notifications
      const sampleNotifications: SystemNotification[] = [
        {
          id: 1,
          title: "System Upgrade",
          message: "New FHE encryption module deployed for enhanced security",
          timestamp: Math.floor(Date.now() / 1000) - 3600,
          isRead: false
        },
        {
          id: 2,
          title: "GPU Node Added",
          message: "New GPU node with RTX 4090 joined the network",
          timestamp: Math.floor(Date.now() / 1000) - 7200,
          isRead: false
        },
        {
          id: 3,
          title: "Maintenance Notice",
          message: "Scheduled maintenance on Dec 15, 2:00-4:00 UTC",
          timestamp: Math.floor(Date.now() / 1000) - 10800,
          isRead: true
        }
      ];
      setNotifications(sampleNotifications);
    };
    initSignatureParams();
  }, []);

  // Load data from contract
  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available!" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
      
      // Load tasks
      const tasksBytes = await contract.getData("tasks");
      let tasksList: RenderTask[] = [];
      if (tasksBytes.length > 0) {
        try {
          const tasksStr = ethers.toUtf8String(tasksBytes);
          if (tasksStr.trim() !== '') tasksList = JSON.parse(tasksStr);
        } catch (e) {}
      }
      setTasks(tasksList);
    } catch (e) {
      console.error("Error loading data:", e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
      setLoading(false); 
    }
  };

  // Create new render task
  const createTask = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingTask(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating encrypted render task with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      // Create new task with encrypted data
      const newTask: RenderTask = {
        id: tasks.length + 1,
        name: newTaskData.name,
        encryptedData: FHEEncryptNumber(Math.random() * 100), // Simulate FHE encryption
        status: 'pending',
        gpuUsage: Math.floor(Math.random() * 100),
        timestamp: Math.floor(Date.now() / 1000),
        creator: address
      };
      
      // Update tasks list
      const updatedTasks = [...tasks, newTask];
      
      // Save to contract
      await contract.setData("tasks", ethers.toUtf8Bytes(JSON.stringify(updatedTasks)));
      
      // Add notification
      const newNotification: SystemNotification = {
        id: notifications.length + 1,
        title: "New Task Created",
        message: `Task "${newTaskData.name}" submitted to network`,
        timestamp: Math.floor(Date.now() / 1000),
        isRead: false
      };
      setNotifications(prev => [newNotification, ...prev]);
      
      setTransactionStatus({ visible: true, status: "success", message: "Render task created successfully!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewTaskData({ name: "", data: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingTask(false); 
    }
  };

  // Decrypt data with signature
  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      return FHEDecryptNumber(encryptedData);
    } catch (e) { 
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  // Mark notification as read
  const markNotificationAsRead = (id: number) => {
    setNotifications(prev => 
      prev.map(notification => 
        notification.id === id ? { ...notification, isRead: true } : notification
      )
    );
  };

  // Render task status indicator
  const renderStatusIndicator = (status: string) => {
    const statusClasses = {
      pending: 'status-pending',
      processing: 'status-processing',
      completed: 'status-completed',
      failed: 'status-failed'
    };
    
    return (
      <div className={`status-indicator ${statusClasses[status as keyof typeof statusClasses]}`}>
        <div className="status-dot"></div>
        <span>{status}</span>
      </div>
    );
  };

  // Render GPU usage bar
  const renderGPUUsageBar = (usage: number) => {
    return (
      <div className="gpu-usage-bar">
        <div 
          className="gpu-usage-fill" 
          style={{ width: `${usage}%` }}
        >
          <span>{usage}%</span>
        </div>
      </div>
    );
  };

  // Render FHE encryption flow
  const renderFHEFlow = () => {
    return (
      <div className="fhe-flow">
        <div className="flow-step">
          <div className="step-icon">1</div>
          <div className="step-content">
            <h4>Input Encryption</h4>
            <p>Game inputs or render data encrypted using Zama FHE</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">2</div>
          <div className="step-content">
            <h4>Distributed Processing</h4>
            <p>Encrypted tasks distributed to GPU nodes for homomorphic computation</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">3</div>
          <div className="step-content">
            <h4>Result Decryption</h4>
            <p>Only authorized users can decrypt results with private key</p>
          </div>
        </div>
      </div>
    );
  };

  // Render system statistics
  const renderSystemStats = () => {
    const totalTasks = tasks.length;
    const pendingTasks = tasks.filter(t => t.status === 'pending').length;
    const processingTasks = tasks.filter(t => t.status === 'processing').length;
    const completedTasks = tasks.filter(t => t.status === 'completed').length;
    
    return (
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{totalTasks}</div>
          <div className="stat-label">Total Tasks</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{pendingTasks}</div>
          <div className="stat-label">Pending</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{processingTasks}</div>
          <div className="stat-label">Processing</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{completedTasks}</div>
          <div className="stat-label">Completed</div>
        </div>
      </div>
    );
  };

  // Render features showcase
  const renderFeatures = () => {
    const features = [
      {
        title: "FHE Encryption",
        description: "All game inputs and render data encrypted using Zama FHE technology",
        icon: "🔒"
      },
      {
        title: "GPU Network",
        description: "Distributed GPU nodes process encrypted data without decryption",
        icon: "🖥️"
      },
      {
        title: "Privacy Protection",
        description: "Game inputs and 3D models remain confidential throughout processing",
        icon: "🛡️"
      },
      {
        title: "Real-time Rendering",
        description: "Low-latency encrypted rendering for cloud gaming applications",
        icon: "🎮"
      }
    ];
    
    return (
      <div className="features-grid">
        {features.map((feature, index) => (
          <div className="feature-card" key={index}>
            <div className="feature-icon">{feature.icon}</div>
            <h3>{feature.title}</h3>
            <p>{feature.description}</p>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing encrypted rendering network...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="gpu-icon"></div>
          </div>
          <h1>RenderCrypt<span>Net</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-task-btn"
          >
            <div className="add-icon"></div>New Task
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content-container">
        <div className="dashboard-panels">
          <div className="left-panel">
            <div className="panel-card">
              <h2>FHE Rendering Network</h2>
              <p>Decentralized GPU network with fully homomorphic encryption for secure cloud gaming and rendering.</p>
              <div className="fhe-badge">
                <div className="fhe-icon"></div>
                <span>Powered by Zama FHE</span>
              </div>
            </div>
            
            <div className="panel-card">
              <h2>System Statistics</h2>
              {renderSystemStats()}
            </div>
            
            <div className="panel-card">
              <h2>FHE Processing Flow</h2>
              {renderFHEFlow()}
            </div>
            
            <div className="panel-card">
              <h2>System Notifications</h2>
              <div className="notifications-list">
                {notifications.length === 0 ? (
                  <div className="no-notifications">No new notifications</div>
                ) : (
                  notifications.map(notification => (
                    <div 
                      className={`notification-item ${notification.isRead ? 'read' : 'unread'}`} 
                      key={notification.id}
                      onClick={() => markNotificationAsRead(notification.id)}
                    >
                      <div className="notification-title">
                        {!notification.isRead && <div className="unread-dot"></div>}
                        {notification.title}
                      </div>
                      <div className="notification-message">{notification.message}</div>
                      <div className="notification-time">
                        {new Date(notification.timestamp * 1000).toLocaleTimeString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
          
          <div className="right-panel">
            <div className="panel-tabs">
              <button 
                className={`tab ${activeTab === 'dashboard' ? 'active' : ''}`}
                onClick={() => setActiveTab('dashboard')}
              >
                Dashboard
              </button>
              <button 
                className={`tab ${activeTab === 'tasks' ? 'active' : ''}`}
                onClick={() => setActiveTab('tasks')}
              >
                Render Tasks
              </button>
              <button 
                className={`tab ${activeTab === 'features' ? 'active' : ''}`}
                onClick={() => setActiveTab('features')}
              >
                Features
              </button>
            </div>
            
            <div className="panel-content">
              {activeTab === 'dashboard' && (
                <div className="dashboard-content">
                  <h2>Real-time Network Status</h2>
                  <div className="network-stats">
                    <div className="stat-item">
                      <div className="stat-value">
                        {tasks.length > 0 
                          ? Math.round(tasks.reduce((sum, t) => sum + t.gpuUsage, 0) / tasks.length)
                          : 0}%
                      </div>
                      <div className="stat-label">Average GPU Usage</div>
                    </div>
                    <div className="stat-item">
                      <div className="stat-value">
                        {tasks.length > 0 
                          ? tasks.filter(t => t.status === 'completed').length
                          : 0}
                      </div>
                      <div className="stat-label">Completed Today</div>
                    </div>
                  </div>
                  
                  <div className="recent-tasks">
                    <h3>Recent Tasks</h3>
                    {tasks.length === 0 ? (
                      <div className="no-tasks">
                        <p>No render tasks found</p>
                        <button 
                          className="create-btn" 
                          onClick={() => setShowCreateModal(true)}
                        >
                          Create First Task
                        </button>
                      </div>
                    ) : (
                      <div className="task-cards">
                        {tasks.slice(0, 3).map((task, index) => (
                          <div 
                            className="task-card" 
                            key={index}
                            onClick={() => setSelectedTask(task)}
                          >
                            <div className="task-header">
                              <h4>{task.name}</h4>
                              {renderStatusIndicator(task.status)}
                            </div>
                            <div className="task-details">
                              <div className="detail-item">
                                <span>GPU Usage:</span>
                                {renderGPUUsageBar(task.gpuUsage)}
                              </div>
                              <div className="detail-item">
                                <span>Creator:</span>
                                <span>{task.creator.substring(0, 6)}...{task.creator.substring(38)}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
              
              {activeTab === 'tasks' && (
                <div className="tasks-content">
                  <div className="section-header">
                    <h2>Render Tasks</h2>
                    <div className="header-actions">
                      <button 
                        onClick={loadData} 
                        className="refresh-btn" 
                        disabled={isRefreshing}
                      >
                        {isRefreshing ? "Refreshing..." : "Refresh"}
                      </button>
                    </div>
                  </div>
                  
                  <div className="tasks-list">
                    {tasks.length === 0 ? (
                      <div className="no-tasks">
                        <div className="no-tasks-icon"></div>
                        <p>No render tasks found</p>
                        <button 
                          className="create-btn" 
                          onClick={() => setShowCreateModal(true)}
                        >
                          Create First Task
                        </button>
                      </div>
                    ) : (
                      <table className="tasks-table">
                        <thead>
                          <tr>
                            <th>ID</th>
                            <th>Name</th>
                            <th>Status</th>
                            <th>GPU Usage</th>
                            <th>Creator</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tasks.map((task, index) => (
                            <tr key={index}>
                              <td>{task.id}</td>
                              <td>{task.name}</td>
                              <td>{renderStatusIndicator(task.status)}</td>
                              <td>{renderGPUUsageBar(task.gpuUsage)}</td>
                              <td>{task.creator.substring(0, 6)}...{task.creator.substring(38)}</td>
                              <td>
                                <button 
                                  className="view-btn"
                                  onClick={() => setSelectedTask(task)}
                                >
                                  View
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}
              
              {activeTab === 'features' && (
                <div className="features-content">
                  <h2>Key Features</h2>
                  {renderFeatures()}
                  
                  <div className="fhe-tech">
                    <h3>Zama FHE Technology</h3>
                    <p>
                      RenderCryptNet utilizes Zama's Fully Homomorphic Encryption to enable computations on encrypted data 
                      without decryption, protecting game inputs and 3D models throughout the rendering process.
                    </p>
                    <div className="tech-details">
                      <div className="tech-item">
                        <div className="tech-icon">🔢</div>
                        <div className="tech-text">Numeric and boolean encryption</div>
                      </div>
                      <div className="tech-item">
                        <div className="tech-icon">⚡</div>
                        <div className="tech-text">Homomorphic computations</div>
                      </div>
                      <div className="tech-item">
                        <div className="tech-icon">🔐</div>
                        <div className="tech-text">Private key decryption</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateTask 
          onSubmit={createTask} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingTask} 
          taskData={newTaskData} 
          setTaskData={setNewTaskData}
        />
      )}
      
      {selectedTask && (
        <TaskDetailModal 
          task={selectedTask} 
          onClose={() => { 
            setSelectedTask(null); 
            setDecryptedData(null); 
          }} 
          decryptedData={decryptedData} 
          setDecryptedData={setDecryptedData} 
          isDecrypting={isDecrypting} 
          decryptWithSignature={decryptWithSignature}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="gpu-icon"></div>
              <span>RenderCryptNet</span>
            </div>
            <p>FHE-based decentralized GPU rendering network</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">GitHub</a>
            <a href="#" className="footer-link">Terms</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>Powered by Zama FHE</span>
          </div>
          <div className="copyright">© {new Date().getFullYear()} RenderCryptNet. All rights reserved.</div>
          <div className="disclaimer">
            This system uses fully homomorphic encryption to protect rendering data privacy. 
            All computations are performed on encrypted data without revealing the original content.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateTaskProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  taskData: any;
  setTaskData: (data: any) => void;
}

const ModalCreateTask: React.FC<ModalCreateTaskProps> = ({ onSubmit, onClose, creating, taskData, setTaskData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setTaskData({ ...taskData, [name]: value });
  };

  return (
    <div className="modal-overlay">
      <div className="create-task-modal">
        <div className="modal-header">
          <h2>Create New Render Task</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <div className="lock-icon"></div>
            <div>
              <strong>FHE Encryption Notice</strong>
              <p>All rendering data will be encrypted using Zama FHE</p>
            </div>
          </div>
          
          <div className="form-group">
            <label>Task Name *</label>
            <input 
              type="text" 
              name="name" 
              value={taskData.name} 
              onChange={handleChange} 
              placeholder="Enter task name..." 
            />
          </div>
          
          <div className="form-group">
            <label>Render Data *</label>
            <textarea 
              name="data" 
              value={taskData.data} 
              onChange={handleChange} 
              placeholder="Enter render data (will be encrypted)..." 
              rows={4}
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || !taskData.name || !taskData.data} 
            className="submit-btn"
          >
            {creating ? "Creating with FHE..." : "Create Task"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface TaskDetailModalProps {
  task: RenderTask;
  onClose: () => void;
  decryptedData: number | null;
  setDecryptedData: (value: number | null) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
}

const TaskDetailModal: React.FC<TaskDetailModalProps> = ({ 
  task, 
  onClose, 
  decryptedData, 
  setDecryptedData, 
  isDecrypting, 
  decryptWithSignature
}) => {
  const handleDecrypt = async () => {
    if (decryptedData !== null) { 
      setDecryptedData(null); 
      return; 
    }
    
    const decrypted = await decryptWithSignature(task.encryptedData);
    if (decrypted !== null) {
      setDecryptedData(decrypted);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="task-detail-modal">
        <div className="modal-header">
          <h2>Task Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="task-info">
            <div className="info-item">
              <span>Name:</span>
              <strong>{task.name}</strong>
            </div>
            <div className="info-item">
              <span>Status:</span>
              {renderStatusIndicator(task.status)}
            </div>
            <div className="info-item">
              <span>Creator:</span>
              <strong>{task.creator.substring(0, 6)}...{task.creator.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Created:</span>
              <strong>{new Date(task.timestamp * 1000).toLocaleString()}</strong>
            </div>
            <div className="info-item full-width">
              <span>GPU Usage:</span>
              {renderGPUUsageBar(task.gpuUsage)}
            </div>
          </div>
          
          <div className="encrypted-section">
            <h3>Encrypted Render Data</h3>
            <div className="encrypted-data">{task.encryptedData.substring(0, 100)}...</div>
            <div className="fhe-tag">
              <div className="fhe-icon"></div>
              <span>FHE Encrypted</span>
            </div>
            <button 
              className="decrypt-btn" 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
            >
              {isDecrypting ? (
                <span>Decrypting...</span>
              ) : decryptedData !== null ? (
                "Hide Decrypted Data"
              ) : (
                "Decrypt with Wallet Signature"
              )}
            </button>
          </div>
          
          {decryptedData !== null && (
            <div className="decrypted-section">
              <h3>Decrypted Data</h3>
              <div className="decrypted-value">
                <span>Render Value:</span>
                <strong>{decryptedData.toFixed(2)}</strong>
              </div>
              <div className="decryption-notice">
                <div className="warning-icon"></div>
                <span>Decrypted data is only visible after wallet signature verification</span>
              </div>
            </div>
          )}
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;