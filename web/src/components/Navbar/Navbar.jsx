// 
import SearchBar from "./SearchBar";
import NotificationBell from "./NotificationBell";
import DoctorProfile from "./DoctorProfile";
import { useLocation } from "react-router-dom";
import NotificationDropdown from "../Notification/NotificationDropdown";

import { useState,useEffect,useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchNotifications, selectNotifications, selectUnreadCount } from "../../features/notifications/notificationSlice";
import { selectToken, selectUser } from "../../features/auth/authSlice";
import NavGreeting from "../common/NavGreeting";
import { doctorDisplayName } from "../../utils/greeting";

import { connectSocket } from "../../utils/socket";

const POLL_MS = 60_000; // backup check every minute; new ones normally arrive live over the socket

export default function NavBar() {

    const [showNotifications, setShowNotifications] = useState(false);
    // 
    const dispatch      = useDispatch();
    const token         = useSelector(selectToken);
    const notifications = useSelector(selectNotifications);
    const unreadCount   = useSelector(selectUnreadCount);
    const user          = useSelector(selectUser);

    // Load now, reload the moment the server says a new notification exists,
    // and poll while the tab is visible as a fallback (e.g. socket offline)
    useEffect(() => {
        if (!token) return;
        const fetchNow = () => dispatch(fetchNotifications({ token }));
        const load = () => { if (document.visibilityState === "visible") fetchNow(); };
        load();
        const t = setInterval(load, POLL_MS);
        const socket = connectSocket();
        socket.on("notification:new", fetchNow);
        document.addEventListener("visibilitychange", load);
        return () => {
            clearInterval(t);
            socket.off("notification:new", fetchNow);
            document.removeEventListener("visibilitychange", load);
        };
    }, [dispatch, token]);
    const notificationRef = useRef();
    useEffect(() => {

    function handleClickOutside(event) {

        if (
            notificationRef.current &&
            !notificationRef.current.contains(event.target)
        ) {
            setShowNotifications(false);
        }

    }

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
        document.removeEventListener("mousedown", handleClickOutside);
    };

}, []);


    


    return (
        <nav className="bg-white border-b border-slate-200 px-8 py-4 flex justify-between items-center gap-6 shadow-sm">

            {/* Left */}
            <NavGreeting name={doctorDisplayName(user?.name)} />

            <div className="flex items-center gap-8">
                 {/* <SearchBar /> */}

               <div  ref={notificationRef} className="relative">

    <NotificationBell
        showNotifications={showNotifications}
        setShowNotifications={setShowNotifications}
        unreadCount={unreadCount}
    />

    {showNotifications && (

        <div className="absolute right-0 mt-3">

            <NotificationDropdown
                notifications={notifications}
                unreadCount={unreadCount}
                onClose={() => setShowNotifications(false)}
            />

        </div>

    )}

</div>
               

                <DoctorProfile />
            </div>

        </nav>
    );
}