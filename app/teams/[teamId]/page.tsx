"use client";

import { useState, useEffect, useRef, useCallback } from 'react';
import { useTheme } from '@/lib/theme-context';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import '../../account/account.css';
import './team-room.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Users, Send, LogOut, Moon, Sun, Smile, Camera, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useRouter, useParams } from 'next/navigation';
import EmojiPicker from 'emoji-picker-react';

// TradingView Chart Component
const TradingViewChart = () => {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chartRef.current) {
      // Clear any existing content
      chartRef.current.innerHTML = '';
      
      // Create TradingView widget container
      const widgetContainer = document.createElement('div');
      widgetContainer.className = 'tradingview-widget-container';
      widgetContainer.style.height = '100%';
      widgetContainer.style.width = '100%';
      
      const widgetDiv = document.createElement('div');
      widgetDiv.className = 'tradingview-widget-container__widget';
      widgetDiv.style.height = 'calc(100% - 32px)';
      widgetDiv.style.width = '100%';
      
      const copyrightDiv = document.createElement('div');
      copyrightDiv.className = 'tradingview-widget-copyright';
      copyrightDiv.innerHTML = '<a href="https://www.tradingview.com/" rel="noopener nofollow" target="_blank"><span className="blue-text">Track all markets on TradingView</span></a>';
      
      widgetContainer.appendChild(widgetDiv);
      widgetContainer.appendChild(copyrightDiv);
      chartRef.current.appendChild(widgetContainer);
      
      // Create and append the script
      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
      script.async = true;
      script.innerHTML = JSON.stringify({
        "autosize": true,
        "symbol": "FX:EURUSD",
        "interval": "60",
        "timezone": "Etc/UTC",
        "theme": "dark",
        "style": "1",
        "locale": "en",
        "enable_publishing": false,
        "allow_symbol_change": true,
        "calendar": false,
        "hide_side_toolbar": false,
        "support_host": "https://www.tradingview.com"
      });
      
      widgetDiv.appendChild(script);
    }
  }, []);

  return (
    <div 
      ref={chartRef} 
      style={{ 
        width: '100%', 
        height: '100%',
        backgroundColor: '#1f2937',
        position: 'relative'
      }}
    />
  );
};

interface TeamMember {
  id: string;
  user_id: string;
  role: string;
  profiles?: {
    username: string;
    full_name: string;
  };
}

interface ChatMessage {
  id: string;
  user_id: string;
  content: string;
  message_type?: string;
  image_url?: string;
  image_path?: string;
  created_at: string;
  profiles?: {
    username: string;
    full_name: string;
  };
}

interface Team {
  id: string;
  name: string;
  description: string;
}

interface UserProfile {
  username: string;
  full_name: string;
  id: string;
}

export default function TeamRoomPage() {
  const router = useRouter();
  const params = useParams();
  const teamId = params.teamId as string;
  
  const { isDarkMode, toggleTheme, isLoaded } = useTheme();
  const [team, setTeam] = useState<Team | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connectionStatus, setConnectionStatus] = useState('Connected');
  
  const [newMessage, setNewMessage] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [lastMessageTime, setLastMessageTime] = useState<Date | null>(null);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const isPollingRef = useRef(false);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const lastMessageCountRef = useRef(0);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Don't render until theme is loaded to prevent flash
  if (!isLoaded) {
    return (
      <div className="loading-container theme-dark">
        <div className="text-center">
          <div className="loading-spinner"></div>
          <p className="loading-text">Loading...</p>
        </div>
      </div>
    );
  }

  useEffect(() => {
    initializeTeamRoom();
    
    // Cleanup on unmount
    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
    };
  }, [teamId]);

  useEffect(() => {
    // Only auto-scroll if new messages were added and user hasn't manually scrolled up
    if (messages.length > lastMessageCountRef.current && shouldAutoScrollRef.current) {
      scrollToBottom();
    }
    lastMessageCountRef.current = messages.length;
  }, [messages]);

  // Close emoji picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(event.target as Node)) {
        setShowEmojiPicker(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const initializeTeamRoom = async () => {
    try {
      setLoading(true);
      setError('');
      setConnectionStatus('Checking authentication...');

      // Step 1: Check user authentication
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      
      if (authError || !user) {
        console.error('Auth error:', authError);
        setError('Please log in to access team rooms');
        router.push('/auth/login');
        return;
      }

      setCurrentUser(user);
      setConnectionStatus('Loading team data...');

      // Get user profile
      const { data: profile } = await supabase
        .from('profiles')
        .select('id, username, full_name')
        .eq('id', user.id)
        .single();

      if (profile) {
        setUserProfile(profile);
      }

      // Step 2: Check if team exists and user is a member
      const { data: membership, error: membershipError } = await supabase
        .from('team_members')
        .select(`
          *,
          teams (
            id,
            name,
            description
          )
        `)
        .eq('team_id', teamId)
        .eq('user_id', user.id)
        .single();

      if (membershipError || !membership) {
        console.error('Membership error:', membershipError);
        setError('You are not a member of this team or the team does not exist');
        setLoading(false);
        return;
      }

      setTeam(membership.teams as Team);
      setConnectionStatus('Loading team members...');

      // Step 3: Load team members (with error handling)
      try {
        const { data: membersData, error: membersError } = await supabase
          .from('team_members')
          .select(`
            *,
            profiles (
              username,
              full_name
            )
          `)
          .eq('team_id', teamId);

        if (!membersError && membersData) {
          setMembers(membersData);
        } else {
          console.warn('Could not load members:', membersError);
          setMembers([]);
        }
      } catch (err) {
        console.warn('Members loading failed:', err);
        setMembers([]);
      }

      setConnectionStatus('Loading chat history...');

      // Step 4: Load recent messages (with error handling)
      try {
        await loadMessages();
      } catch (err) {
        console.warn('Messages loading failed:', err);
        setMessages([]);
      }

      setConnectionStatus('Connected');
      setLoading(false);

    } catch (err) {
      console.error('Team room initialization error:', err);
      setError('Failed to load team room. Please try again.');
      setLoading(false);
    }
  };

  const loadMessages = async () => {
    try {
      setIsLoadingMessages(true);
      console.log('Loading messages for team:', teamId);
      console.log('Current user:', currentUser?.id);
      
      const { data: messagesData, error: messagesError } = await supabase
        .from('team_messages')
        .select(`
          id,
          user_id,
          content,
          message_type,
          image_url,
          image_path,
          message_type,
          image_url,
          image_path,
          created_at,
          team_id
        `)
        .eq('team_id', teamId)
        .order('created_at', { ascending: true })
        .limit(500); // Increased limit to 500 messages

      if (!messagesError && messagesData) {
        console.log('Messages loaded:', messagesData.length);
        
        // Get user profiles separately to avoid join issues
        const userIds = [...new Set(messagesData.map(msg => msg.user_id))];
        console.log('Getting profiles for user IDs:', userIds);
        
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, username, full_name')
          .in('id', userIds);
        
        console.log('Profiles loaded:', profiles);
        
        // Combine messages with profile data
        const messagesWithProfiles = messagesData.map(message => ({
          ...message,
          profiles: profiles?.find(p => p.id === message.user_id)
        }));
        
        console.log('Messages with profiles:', messagesWithProfiles);
        setMessages(messagesWithProfiles);
      } else {
        console.warn('Messages query error:', messagesError);
        console.warn('Error details:', messagesError?.details);
        console.warn('Error hint:', messagesError?.hint);
        setMessages([]);
      }
    } catch (err) {
      console.error('Load messages error:', err);
      setMessages([]);
    } finally {
      setIsLoadingMessages(false);
    }
  };

  // Real-time message polling with smart intervals
  const startMessagePolling = useCallback(() => {
    if (isPollingRef.current || !currentUser) return;
    
    isPollingRef.current = true;
    
    // Moderate polling when active (every 3 seconds for better real-time feel)
    const pollMessages = async () => {
      try {
        await loadMessages();
        setConnectionStatus('🟢 Live');
        setIsOnline(true);
      } catch (error) {
        console.error('Polling error:', error);
        setConnectionStatus('🔴 Reconnecting...');
        setIsOnline(false);
      }
    };
    
    // Set up interval - 3 seconds for better real-time experience
    pollIntervalRef.current = setInterval(pollMessages, 3000);
    
    // Slow down polling when tab is not visible (save resources)
    const handleVisibilityChange = () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
      
      if (document.hidden) {
        // Slower polling when tab is hidden (every 10 seconds)
        pollIntervalRef.current = setInterval(pollMessages, 10000);
      } else {
        // Normal polling when tab is active (every 3 seconds)
        pollIntervalRef.current = setInterval(pollMessages, 3000);
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
      isPollingRef.current = false;
    };
  }, [currentUser]);

  useEffect(() => {
    if (team && currentUser) {
      const cleanup = startMessagePolling();
      return cleanup;
    }
  }, [team, currentUser, startMessagePolling]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleImageSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file');
      return;
    }

    // Validate file size (5MB limit)
    if (file.size > 5 * 1024 * 1024) {
      setError('Image size must be less than 5MB');
      return;
    }

    setSelectedImage(file);
    
    // Create preview URL
    const reader = new FileReader();
    reader.onload = (e) => {
      setImagePreview(e.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const removeSelectedImage = () => {
    setSelectedImage(null);
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Optimistic message sending for instant feedback
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!newMessage.trim() && !selectedImage) || !currentUser || isSendingMessage) return;

    const messageToSend = newMessage.trim();
    console.log('Sending message:', messageToSend, 'with image:', !!selectedImage);
    console.log('Team ID:', teamId);
    console.log('User ID:', currentUser.id);
    
    setIsSendingMessage(true);
    setError(''); // Clear any previous errors
    
    try {
      let imageUrl = null;
      let imagePath = null;

      // Upload image if selected
      if (selectedImage) {
        console.log('Uploading image:', selectedImage.name);
        console.log('Image size:', selectedImage.size, 'bytes');
        console.log('Image type:', selectedImage.type);
        
        const fileExt = selectedImage.name.split('.').pop();
        const fileName = `teams/${teamId}/${currentUser.id}/${Date.now()}.${fileExt}`;
        
        console.log('Upload path:', fileName);
        
        // First check if bucket exists
        const { data: buckets, error: bucketsError } = await supabase.storage.listBuckets();
        console.log('Available buckets:', buckets?.map(b => b.name));
        
        if (bucketsError) {
          console.error('Error checking buckets:', bucketsError);
          setError(`Storage error: ${bucketsError.message}`);
          setIsSendingMessage(false);
          return;
        }
        
        const teamImagesBucket = buckets?.find(b => b.name === 'team-images');
        if (!teamImagesBucket) {
          console.error('team-images bucket not found');
          setError('Image storage not configured. Please run the storage migration.');
          setIsSendingMessage(false);
          return;
        }
        
        console.log('team-images bucket found:', teamImagesBucket);
        
        const { data: uploadData, error: uploadError } = await supabase.storage
          .from('team-images')
          .upload(fileName, selectedImage);

        if (uploadError) {
          console.error('Error uploading image:', uploadError);
          console.error('Upload error details:', uploadError.message);
          console.error('Upload error status:', uploadError.statusCode);
          console.error('Upload error status:', uploadError.statusCode);
          setError(`Failed to upload image: ${uploadError.message}`);
          setIsSendingMessage(false);
          return;
        }

        console.log('Upload successful:', uploadData);
        
        // Get public URL
        const { data: { publicUrl } } = supabase.storage
          .from('team-images')
          .getPublicUrl(fileName);

        imageUrl = publicUrl;
        imagePath = fileName;
        console.log('Image uploaded successfully:', imageUrl);
      }

      const { data, error } = await supabase
        .from('team_messages')
        .insert({
          team_id: teamId,
          user_id: currentUser.id,
          content: messageToSend || null,
          message_type: selectedImage ? 'image' : 'text',
          image_url: imageUrl,
          image_path: imagePath
        })
        .select('id, user_id, content, message_type, image_url, image_path, created_at, team_id');

      if (error) {
        console.error('Error sending message:', error);
        console.error('Error details:', error.details);
        console.error('Error hint:', error.hint);
        console.error('Error code:', error.code);
        setError(`Failed to send message: ${error.message}`);
        setIsSendingMessage(false);
        return;
      }

      console.log('Message sent successfully:', data);
      
      // Clear input and image
      setNewMessage('');
      removeSelectedImage();
      
      // Add the new message immediately with user profile
      if (data && data.length > 0) {
        const newMessage = {
          ...data[0],
          profiles: {
            username: userProfile?.username || 'You',
            full_name: userProfile?.full_name || 'You'
          }
        };
        setMessages(prev => {
          // Avoid duplicate messages by checking if message already exists
          const messageExists = prev.some(msg => msg.id === newMessage.id);
          if (messageExists) {
            return prev;
          }
          
          // Keep only the most recent 500 messages to prevent memory issues
          const updatedMessages = [...prev, newMessage];
          if (updatedMessages.length > 500) {
            return updatedMessages.slice(-500);
          }
          return updatedMessages;
        });
      }
      
      // Reload messages after a longer delay to avoid conflicts
      setTimeout(async () => {
        await loadMessages();
      }, 2000);
      
    } catch (err) {
      console.error('Send message error:', err);
      setError(`Failed to send message: ${err}`);
    } finally {
      setIsSendingMessage(false);
    }
  };

  const handleEmojiClick = (emojiData: any) => {
    const emoji = emojiData.emoji;
    setNewMessage(prev => prev + emoji);
    setShowEmojiPicker(false);
    
    // Focus back on input
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/');
  };

  const formatTime = (dateString: string) => {
    return new Date(dateString).toLocaleTimeString([], { 
      hour: '2-digit', 
      minute: '2-digit' 
    });
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return 'Today';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    } else {
      return date.toLocaleDateString();
    }
  };

  if (loading) {
    return (
      <div className={`loading-container ${isDarkMode ? 'theme-dark' : 'theme-light'}`}>
        <div className="text-center">
          <div className="loading-spinner"></div>
          <p className="loading-text">Loading team room...</p>
        </div>
      </div>
    );
  }

  if (error && !team) {
    return (
      <div className={`loading-container ${isDarkMode ? 'theme-dark' : 'theme-light'}`}>
        <div className="text-center">
          <p className="error-text">{error}</p>
          <Button onClick={() => router.push('/teams')} className="btn-primary mt-4">
            Back to Teams
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={`team-room-page ${isDarkMode ? 'theme-dark' : 'theme-light'}`}>
      {/* Team Room Header */}
      <div className="team-room-header">
        <div className="header-left">
          <button onClick={() => router.push('/teams')} className="back-button">
            <ArrowLeft className="w-4 h-4" />
            Back to Teams
          </button>
          
          <div className="team-info">
            <h1 className="team-name">{team?.name}</h1>
            <div className="team-stats">
              <Users className="w-4 h-4" />
              <span>{members.length} members</span>
              <Badge variant="outline" className="connection-status connected">
                {connectionStatus}
              </Badge>
            </div>
          </div>
        </div>

        <div className="header-controls">
          <ThemeToggle />
          <button onClick={handleLogout} className="btn-logout">
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </div>

      {/* Main Content - Chart and Chat Side by Side */}
      <div className="team-room-content">
        {/* Chart Section (Left Side) */}
        <div className="chart-section">
          <div className="chart-container">
            <TradingViewChart />
          </div>
        </div>

        {/* Chat Section (Right Sidebar) */}
        <div className="chat-section">
          <div className="chat-header">
            <h3>Team Chat</h3>
            <Badge variant="outline" className={`connection-status ${isOnline ? 'connected' : 'reconnecting'}`}>
              {isOnline ? '🟢 Live' : '🔴 Offline'}
            </Badge>
          </div>

          <div className="chat-messages" ref={chatContainerRef}>
            {isLoadingMessages && messages.length === 0 ? (
              <div className="empty-chat">
                <div className="loading-spinner"></div>
                <p>Loading chat history...</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="empty-chat">
                <p>No messages yet. Start the conversation!</p>
              </div>
            ) : (
              messages.map((message) => (
                <div 
                  key={message.id} 
                  className={`chat-message ${message.user_id === currentUser?.id ? 'own-message' : ''}`}
                >
                  <div className="message-header">
                    <span className="message-author">
                      {message.profiles?.full_name || message.profiles?.username || 'Unknown User'}
                    </span>
                    <span className="message-time">
                      {formatTime(message.created_at)}
                    </span>
                  </div>
                  
                  {message.content && (
                    <div className="message-content">
                      {message.content}
                    </div>
                  )}
                  
                  {message.image_url && (
                    <div className="message-image">
                      <img 
                        src={message.image_url} 
                        alt="Shared image" 
                        className="chat-image"
                        onClick={() => setLightboxImage(message.image_url!)}
                      />
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Chat Input */}
          <form onSubmit={handleSendMessage} className="chat-input-form">
            {/* Image Preview */}
            {selectedImage && imagePreview && (
              <div className="image-preview-container">
                <div className="image-preview">
                  <img 
                    src={imagePreview} 
                    alt="Preview" 
                    className="preview-image"
                  />
                  <div className="image-info">
                    <div className="image-name">{selectedImage.name}</div>
                    <div className="image-size">{formatFileSize(selectedImage.size)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={removeSelectedImage}
                    className="remove-image-button"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <div className="chat-input-container">
              {/* Image Upload Button */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageSelect}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="image-button"
                disabled={isSendingMessage}
                title="Upload image"
              >
                <Camera className="w-4 h-4" />
              </button>

              {/* Emoji Picker */}
              <div className="emoji-picker-container" ref={emojiPickerRef}>
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                  className="emoji-button"
                  disabled={isSendingMessage}
                >
                  <Smile className="w-4 h-4" />
                </button>
                
                {showEmojiPicker && (
                  <div className="emoji-picker-wrapper">
                    <EmojiPicker
                      onEmojiClick={handleEmojiClick}
                      theme={isDarkMode ? 'dark' : 'light'}
                      width={300}
                      height={400}
                    />
                  </div>
                )}
              </div>

              <Input
                ref={inputRef}
                type="text"
                placeholder={selectedImage ? "Add a caption..." : "Type a message..."}
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                className="chat-input"
                disabled={isSendingMessage}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage(e);
                  }
                }}
              />

              <button
                type="submit"
                className={`send-button ${!isOnline ? 'offline' : ''}`}
                disabled={(!newMessage.trim() && !selectedImage) || isSendingMessage || !isOnline}
              >
                {isSendingMessage ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>

            {!isOnline && (
              <div className="offline-indicator">
                You're offline. Messages will be sent when connection is restored.
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Image Lightbox */}
      {lightboxImage && (
        <div 
          className="lightbox-overlay"
          onClick={() => setLightboxImage(null)}
        >
          <img 
            src={lightboxImage} 
            alt="Enlarged image" 
            className="lightbox-image"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            onClick={() => setLightboxImage(null)}
            className="lightbox-close"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}