import { Stethoscope } from "lucide-react";
import ProfilePhoto from "./ProfilePhoto";

export default function DoctorProfileCard({ doctor, photoUrl, token, onPhotoChange }) {

    return (

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">

            <div className="flex items-center gap-8">

                <ProfilePhoto url={photoUrl} name={doctor.name} token={token} onChange={onPhotoChange} />

                <div>

                    <h2 className="text-3xl font-bold text-slate-800">
                        {doctor.name}
                    </h2>

                    <div className="flex items-center gap-2 mt-3 text-blue-600">

                        <Stethoscope size={20} />

                        <span className="font-semibold">

                            {doctor.specialization}

                        </span>

                    </div>

                    <p className="text-gray-500 mt-3">

                        {doctor.hospital}

                    </p>

                </div>

            </div>

        </div>

    );

}